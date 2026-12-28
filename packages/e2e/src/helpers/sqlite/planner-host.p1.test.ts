import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject, openProject } from "./planner-host.fixture";

test("the isolated SDK host discovers a generated project, filters, edits and reopens its board without PGlite", async () => {
  const root = mkdtempSync(join(tmpdir(), "planner-host-"));
  try {
    await createProject(root, 120);
    {
      using host = openProject(root);
      expect(host.projects()).toEqual([{ id: "p", name: "Generated" }]);
      expect(() => host.connect("other", "pstdio.planner")).toThrow("owner");
      expect(() => host.connect("p", "other")).toThrow("owner");
      const { page, storage } = host.connect("p", "pstdio.planner");
      const first = await page();
      expect(first.rows.length).toBe(50);
      expect(first.rows[0]?.resource).toMatchObject({ id: "row-0", shorthand: "P-7000" });
      expect(first.rows[0]?.title).toBe("Card 0");
      const ready = await page("ready");
      expect(ready.rows).toHaveLength(40);
      expect(ready.rows.every((row) => row.attributes.status === "ready")).toBe(true);
      const id = storage.records.id("ticket:row-0");
      const changed: string[][] = [];
      const stop = storage.observe((event) => changed.push([...(event.recordIds ?? [])]), { recordIds: [id] });
      const before = await storage.records.read(id);
      const edit = {
        operationId: "move",
        edits: [{ recordId: id, expectedRevision: before.revision, set: { "/statusId": "done" } }],
      };
      const saved = await storage.records.commitIfCurrent(edit);
      expect(saved?.state).toBe("saved-locally");
      expect(await storage.records.commitIfCurrent(edit)).toEqual(saved);
      expect(await storage.records.commitIfCurrent({ ...edit, operationId: "stale" })).toBeNull();
      expect(changed).toEqual([[id]]);
      stop.close();
      expect((await page("ready")).rows).toHaveLength(39);
      await expect(storage.records.query({ index: "unknown" })).rejects.toThrow();
    }
    using reopened = openProject(root);
    const { page } = reopened.connect("p", "pstdio.planner");
    expect((await page("done")).rows[0]?.resource).toMatchObject({ id: "row-0", shorthand: "P-7000" });
    expect((await page("ready")).rows).toHaveLength(39);
    expect(readdirSync(root).every((file) => file.includes(".sqlite"))).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
