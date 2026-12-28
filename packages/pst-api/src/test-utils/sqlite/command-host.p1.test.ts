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
      using host = openCommandProject(root);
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
    using next = openCommandProject(root);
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
    expect(() => openCommandProject(root)).toThrow("Mismatched Activity");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  }
});
