import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openChanges } from "./activity.fixture";
import { createCommandProject, openCommandProject } from "./command-host.fixture";

test("the Planner update-ticket command resolves a display name and persists both the ticket and its Activity entry", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-command-"));
  try {
    await createCommandProject(root, 1000);
    let key: string;
    {
      using host = await openCommandProject(root);
      const events: unknown[] = [];
      host.eventBus.subscribe((e) => {
        events.push(e.data);
      });
      const { ticket, activityId } = await host.move("row-979", "In Progress");
      expect(ticket).toMatchObject({ id: "row-979", statusId: "in-progress", shorthand: "P-7979" });
      expect(activityId).toBeString();
      key = activityId!;
      expect(events).toEqual([{ ticketId: "row-979", activityId: key }]);
      expect((await host.page("in-progress")).rows.map((row) => row.id)).toEqual(["row-979"]);
      await expect(host.move("row-979", "missing status")).rejects.toThrow();
      expect(events).toHaveLength(1);
      const id = host.storage.records.id("ticket:row-979");
      const saved = await host.storage.records.read(id);
      const tampered = { ...(saved.value as object), title: "Changed", statusId: "done" };
      await expect(
        host.storage.records.commitIfCurrent({
          operationId: "forge",
          edits: [{ recordId: id, expectedRevision: saved.revision, replace: tampered }],
        }),
      ).rejects.toThrow("Unsupported fixture edit");
      expect(await host.storage.records.read(id)).toEqual(saved);
      await expect(host.storage.collection("tickets").put("row-979", tampered)).rejects.toThrow();
      host.work.freeze("p");
      await expect(host.move("row-979", "Done")).rejects.toThrow();
    }
    using next = await openCommandProject(root);
    const entry = await next.change("row-979", key);
    expect(entry.changes).toEqual([
      {
        field: "statusId",
        label: "Status",
        before: "backlog",
        after: "in-progress",
        beforeLabel: "Backlog",
        afterLabel: "In Progress",
      },
    ]);
    await expect(next.change("row-978", key)).rejects.toThrow("another resource");
    expect((await next.page("in-progress")).rows[0]?.resource?.shorthand).toBe("P-7979");
    const moved = await next.move("row-979", "Done");
    expect((await next.change("row-979", moved.activityId!)).changes?.[0]?.beforeLabel).toBe("In Progress");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);

test("replaying a change preserves evidence and a different journal cannot silently replace it", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-command-")),
    other = mkdtempSync(join(tmpdir(), "ps-other-"));
  try {
    await createCommandProject(root, 1);
    await createCommandProject(other, 1);
    {
      using first = openChanges(root);
      using second = openChanges(root);
      const ref = { projectId: "p", extensionId: "pstdio.planner", type: "ticket", id: "row-0" };
      const author = { id: "test", type: "system" as const, name: "Test" };
      const input = {
        kind: "change" as const,
        key: "same",
        body: "Status changed",
        changes: [{ field: "statusId", label: "Status", before: "ready", after: "done" }],
      };
      const [a, b] = await Promise.all([first.append(ref, input, author), second.append(ref, input, author)]);
      expect(a).toEqual(b);
      await expect(first.append(ref, { ...input, body: "different" }, author)).rejects.toThrow("reused");
    }
    copyFileSync(join(other, "activity.sqlite"), join(root, "activity.sqlite"));
    await expect(openCommandProject(root)).rejects.toThrow("Mismatched Activity");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  }
});

for (const [boundary, file, statement] of [
  ["enqueue", "records", "INSERT ON deliveries"],
  ["append", "activity", "INSERT ON operations"],
  ["acknowledge", "records", "DELETE ON deliveries"],
] as const) {
  test(`an interruption at ${boundary} leaves either no move or one recoverable change`, async () => {
    const root = mkdtempSync(join(tmpdir(), "ps-interrupt-"));
    try {
      await createCommandProject(root, 1);
      const connect = (name: string) => new Database(join(root, `${name}.sqlite`), { readwrite: true });
      {
        using affected = connect(file);
        affected.exec(`CREATE TRIGGER interrupt BEFORE ${statement} BEGIN SELECT RAISE(ABORT,'Interrupted');END`);
        using host = await openCommandProject(root);
        await expect(host.move("row-0", "In Progress")).rejects.toThrow("Interrupted");
        expect(host.eventBus.seq).toBe(0);
      }
      const saved = boundary !== "enqueue";
      if (saved) await expect(openCommandProject(root)).rejects.toThrow("Interrupted");
      using records = connect("records");
      using activity = connect("activity");
      const outstanding = () => records.query("SELECT COUNT(*) AS n FROM deliveries").get();
      const published = () => activity.query("SELECT COUNT(*) AS n FROM operations").get();
      expect(outstanding()).toEqual({ n: Number(saved) });
      expect(published()).toEqual({ n: Number(boundary === "acknowledge") });
      (file === "records" ? records : activity).exec("DROP TRIGGER interrupt");
      for (let attempt = 0; attempt < 2; attempt++) {
        using recovered = await openCommandProject(root);
        const id = recovered.storage.records.id("ticket:row-0");
        expect((await recovered.storage.records.read(id)).value).toMatchObject({
          statusId: saved ? "in-progress" : "ready",
        });
        expect(outstanding()).toEqual({ n: 0 });
        expect(published()).toEqual({ n: Number(saved) });
        if (saved) {
          const entry = activity.query<{ id: string }, []>("SELECT id FROM records").get()!;
          expect((await recovered.change("row-0", entry.id.slice("entry/".length))).changes).toMatchObject([
            { field: "statusId", beforeLabel: "Todo", afterLabel: "In Progress" },
          ]);
        }
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}

test("an observer can save independently of the triggering command", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-observe-"));
  try {
    await createCommandProject(root, 2);
    using host = await openCommandProject(root);
    const { storage } = host;
    const recordId = storage.records.id("ticket:row-1");
    const { revision } = await storage.records.read(recordId);
    let observed: Promise<unknown> | undefined;
    const stop = storage.observe(
      () => {
        observed = Promise.resolve(
          storage.records.commitIfCurrent({
            operationId: "independent",
            edits: [{ recordId, expectedRevision: revision, set: { "/statusId": "done" } }],
          }),
        ).catch((error) => error);
      },
      { recordIds: [storage.records.id("ticket:row-0")] },
    );
    const { activityId } = await host.move("row-0", "In Progress");
    stop.close();
    expect(await observed).toMatchObject({ state: "saved-locally" });
    expect((await storage.records.read(recordId)).value).toMatchObject({ statusId: "done" });
    expect((await host.change("row-0", activityId!)).changes?.[0]?.beforeLabel).toBe("Todo");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
