import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeBackendWorkers, stopExtensionPreparation } from "pst-extensions";
import { ProjectRemovalInProgress } from "../../services/project-work";
import { createCommandProject } from "./command-host.fixture";
import { openDispatch } from "./dispatch.fixture";

test("the built-in Planner worker resolves a ticket, saves Activity and signals the actual change event", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-worker-"));
  try {
    await createCommandProject(root, 1000);
    using db = new Database(join(root, "records.sqlite"), { readwrite: true });
    const indexes = () => db.query("SELECT name FROM sqlite_schema WHERE type='index' ORDER BY name").all();
    const before = indexes();
    {
      await using app = await openDispatch(root);
      const { definitions } = await app.start();
      expect(definitions).toBeGreaterThan(0);
      expect(indexes()).toEqual(before);
      const records = app.storage.records;
      const key = records.id("ticket:row-979");
      const batch = await records.readMany([key, records.id("ticket:missing"), key]);
      expect(batch.map((row) => row.exists)).toEqual([true, false, true]);
      expect(batch[0]).toEqual(batch[2]);
      await expect(records.readMany(Array(101).fill(key))).rejects.toThrow("at most 100");
      const statuses = app.storage.collection("ticket-statuses");
      const status = await statuses.read("in-progress");
      expect(status).toBeTruthy();
      let renamed: Promise<unknown> | undefined;
      const observer = app.storage.observe(
        () => {
          renamed = Promise.resolve(statuses.put("in-progress", { ...(status!.value as object), name: "Working" }));
        },
        { recordIds: [key] },
      );
      const result = await app.move("row-979", "In Progress");
      observer.close();
      expect(renamed).toBeDefined();
      await renamed;
      expect((await statuses.read("in-progress"))?.value).toMatchObject({ name: "Working" });
      const published = app.eventBus.getSince(0).filter((event) => event.table === "resource_activity");
      expect(published).toMatchObject([
        { data: { resource: { id: "row-979", type: "ticket", projectId: "p", extensionId: "pstdio.planner" } } },
      ]);
      expect(result.ticket).toMatchObject({ id: "row-979", shorthand: "P-7979", statusId: "in-progress" });
      expect(result.eventIds).toContain("pstdio.planner.event.tickets.changed");
      expect(db.query("SELECT COUNT(*) AS n FROM deliveries").get()).toEqual({ n: 0 });
      expect((await app.page("in-progress")).rows[0]?.id).toBe("row-979");
      db.exec("CREATE TRIGGER interrupt BEFORE DELETE ON deliveries BEGIN SELECT RAISE(ABORT,'Interrupted');END");
      await expect(app.move("row-979", "Done")).rejects.toThrow("Interrupted");
      db.exec("DROP TRIGGER interrupt");
      expect(db.query("SELECT COUNT(*) AS n FROM deliveries").get()).toEqual({ n: 1 });
    }
    await using next = await openDispatch(root);
    using activity = new Database(join(root, "activity.sqlite"), { readonly: true });
    const rows = activity.query<{ id: string }, []>("SELECT id FROM records").all();
    expect(rows).toHaveLength(2);
    const entries = await Promise.all(rows.map((row) => next.change("row-979", row.id.slice("entry/".length))));
    for (const entry of entries)
      expect(entry.author).toMatchObject({ type: "system", id: "pstdio.planner", extensionId: "pstdio.planner" });
    expect(entries.find((e) => e.changes?.[0]?.afterLabel === "Done")?.changes?.[0]?.beforeLabel).toBe("Working");
    expect(entries.map((entry) => entry.changes?.[0]?.afterLabel).sort()).toEqual(["Done", "In Progress"]);
    expect((await next.page("done")).rows[0]?.resource?.shorthand).toBe("P-7979");
    expect(db.query("SELECT COUNT(*) AS n FROM deliveries").get()).toEqual({ n: 0 });
    next.work.freeze("p");
    await expect(next.move("row-979", "Working")).rejects.toThrow(ProjectRemovalInProgress);
  } finally {
    await Promise.all([closeBackendWorkers(), stopExtensionPreparation()]);
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
