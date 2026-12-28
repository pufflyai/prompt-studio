import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject, openProject } from "./planner-host.fixture";

const definitions = { index: "definitions:ticket-statuses", fields: ["body"], limit: 2 };
const key = "timeline.deadlines";

test("Planner settings, status queries and moves use the same live records after reopening", async () => {
  const root = mkdtempSync(join(tmpdir(), "planner-definitions-"));
  try {
    await createProject(root, 3, "local");
    {
      using host = openProject(root, "local");
      const { storage, page } = host.connect("p", "pstdio.planner");
      await page();
      const statuses = storage.collection<{ id: string; name: string }>("ticket-statuses");
      const first = await storage.records.query(definitions);
      expect(first.cursor).toBeTruthy();
      const second = await storage.records.query({ ...definitions, cursor: first.cursor! });
      expect(second.records).toHaveLength(2);
      expect(second.records[0]?.recordId).not.toBe(first.records[0]?.recordId);
      const ready = await statuses.read("ready");
      expect(ready?.value.name).toBe("Todo");
      const changed: string[] = [];
      const listener = storage.observe((event) => changed.push(...(event.recordIds ?? [])));
      expect(await statuses.updateIfUnchanged("ready", ready!.revision, { ...ready!.value, name: "Next" })).toBe(true);
      expect(await statuses.updateIfUnchanged("ready", ready!.revision, ready!.value)).toBe(false);
      await expect(storage.records.query({ ...definitions, cursor: first.cursor! })).rejects.toThrow();
      const result = await storage.records.query({ ...definitions, limit: 500 });
      const updated = result.records.find((row) => (row.fields.body as { id: string }).id === "ready")!;
      expect(updated.fields.body).toMatchObject({ name: "Next" });
      expect((await storage.records.read(updated.recordId)).revision).toBe(updated.revision);
      expect(await storage.get(key)).toEqual({ deadlines: [] });
      await storage.set(key, { deadlines: [], label: "edited" });
      expect(changed).toEqual([updated.recordId, storage.records.id(key)]);
      listener.close();
      const extra = { ...ready!.value, id: "review", name: "Review" };
      const created = await Promise.all([
        statuses.createIfAbsent("review", extra),
        statuses.createIfAbsent("review", extra),
      ]);
      expect(created.sort()).toEqual([false, true]);
      const recordId = storage.records.id("ticket:row-0");
      const before = await storage.records.read(recordId);
      const edit = {
        operationId: "review",
        edits: [{ recordId, expectedRevision: before.revision, set: { "/statusId": "review" } }],
      };
      expect((await storage.records.commitIfCurrent(edit))?.state).toBe("saved-locally");
      expect((await page("review")).rows).toHaveLength(1);
      const stale = {
        ...edit,
        operationId: "renumber",
        edits: [{ recordId, expectedRevision: before.revision, set: { "/shorthand": "P-8" } }],
      };
      await expect(storage.records.commitIfCurrent(stale)).rejects.toThrow("Unsupported fixture edit");
      const missing = storage.records.id("other");
      const absent = await storage.records.read(missing);
      await expect(
        storage.records.commitIfCurrent({
          operationId: "missing",
          edits: [{ recordId: missing, expectedRevision: absent.revision, set: { "/statusId": "ready" } }],
        }),
      ).rejects.toThrow("Unsupported fixture edit");
      expect(host.pending(10)).toHaveLength(0);
    }
    using host = openProject(root, "local");
    const { storage, page } = host.connect("p", "pstdio.planner");
    expect((await page("review")).rows[0]?.resource?.shorthand).toBe("P-7000");
    expect(await storage.collection("ticket-statuses").get("ready")).toMatchObject({ name: "Next" });
    expect(await storage.get(key)).toMatchObject({ label: "edited" });
    await storage.delete(key);
    expect(await storage.get(key)).toBeUndefined();
    await storage.set(key, { deadlines: [] });
    expect(await storage.get(key)).toEqual({ deadlines: [] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("definition deletion, scope restrictions and a frozen project cannot bypass the owner", async () => {
  const root = mkdtempSync(join(tmpdir(), "planner-access-"));
  try {
    await createProject(root, 1, "local");
    using host = openProject(root, "local");
    const { storage, page } = host.connect("p", "pstdio.planner");
    await page();
    const tags = storage.collection("ticket-tags");
    await expect(storage.collection("ticket-statuses").delete("ready")).rejects.toThrow("in use");
    await expect(tags.put("a", { id: "b" })).rejects.toThrow("Mismatched");
    expect(await tags.get("a")).toBeUndefined();
    await tags.put("a", { id: "a" });
    expect(await tags.deleteIfValue("a", { id: "b" })).toBe(false);
    expect(await tags.deleteIfValue("a", { id: "a" })).toBe(true);
    expect(await tags.list()).toEqual([]);
    expect((await storage.records.query({ ...definitions, index: "definitions:ticket-tags" })).records).toEqual([]);
    await expect(storage.set("ticket:row-0", {})).rejects.toThrow();
    await expect(storage.delete("ticket:row-0")).rejects.toThrow();
    await expect(storage.collection("tickets").put("a", {})).rejects.toThrow();
    await expect(
      storage.scope({ type: "resource", resource: { id: "other", type: "ticket" } }).get(key),
    ).rejects.toThrow();
    expect((await page()).rows).toHaveLength(1);
    host.work.freeze("p");
    await expect(tags.put("a", { id: "a" })).rejects.toThrow();
    host.work.hide("p");
    await expect(storage.get(key)).rejects.toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("two handles cannot replace the same definition or create a card with a deleted status", async () => {
  const root = mkdtempSync(join(tmpdir(), "planner-races-"));
  try {
    await createProject(root, 0, "local");
    using first = openProject(root, "local");
    using second = openProject(root, "local");
    const { storage, resources, saveNew } = first.connect("p", "pstdio.planner");
    const left = storage.collection<{ id: string; name: string }>("ticket-statuses");
    const right = second.connect("p", "pstdio.planner").storage.collection("ticket-statuses");
    const old = await left.read("ready");
    const saved = await Promise.all([
      left.updateIfUnchanged("ready", old!.revision, { ...old!.value, name: "Left" }),
      right.updateIfUnchanged("ready", old!.revision, { ...old!.value, name: "Right" }),
    ]);
    expect(saved.filter(Boolean)).toHaveLength(1);
    expect((await left.get("ready"))?.name).toBe(saved[0] ? "Left" : "Right");
    const { id } = await resources.allocate({ kind: "ticket" });
    await right.delete("ready");
    await expect(saveNew(id)).rejects.toThrow("Missing initial status");
    expect((await storage.records.read(storage.records.id(`ticket:${id}`))).exists).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
