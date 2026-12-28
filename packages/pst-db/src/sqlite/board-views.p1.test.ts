import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCore } from "./core";

const board = { project_id: "p", extension_id: "sample.test", board_id: "tasks" };
const draft = (title: string) => ({
  title,
  settings: { viewMode: "list" as const, columnGrouping: "status", rowGrouping: "none", displayProperties: [] },
  filter: { conjunction: "and" as const, rules: [] },
  sorts: [],
});
test("a shared board keeps one selection and order across scoped pages, two connections and failure", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-board-"));
  try {
    using first = openCore(root, "create");
    using other = openCore(root, "existing");
    await first.projectsDBService.create({ id: "p", name: "One" });
    await first.projectsDBService.create({ id: "q", name: "Two" });
    const db = first.boardViewsDBService,
      second = other.boardViewsDBService;
    const start = [draft("open"), draft("work"), draft("done")];
    const initial = await Promise.all([db.initialize(board, start, 1), second.initialize(board, start, 2)]);
    expect(initial.map((rows) => rows.length).sort()).toEqual([0, 3]);
    const saved = await second.list(board);
    const ids = saved.map((row) => row.id);
    expect(saved.map((row) => row.is_default)).toEqual([false, true, false]);
    expect((await db.getDefault(board))?.default_view_id).toBe(ids[1]!);
    const page = await db.query(board, { limit: 2 });
    expect(page.rows).toEqual(saved.slice(0, 2));
    expect((await db.query(board, { cursor: page.nextCursor! })).rows).toEqual(saved.slice(2));
    const native = { ...board, extension_id: null };
    const extra = await db.create({ ...native, ...draft("native") });
    await db.setDefault(native, "builtin");
    expect((await db.query(native, { cursor: page.nextCursor! })).rows).toEqual([extra]);
    expect(await db.get("q", extra.id)).toBeNull();
    await db.setDefault({ ...board, project_id: "q" }, "different");
    expect(await db.listDefaults("p", "sample.test")).toHaveLength(1);
    expect(await db.listDefaults()).toHaveLength(3);
    expect((await db.queryOrphaned("p", { limit: 2 }, ["sample.test"], [])).rows).toHaveLength(2);
    expect((await db.queryOrphaned("p", {}, ["sample.test"], [board])).rows).toEqual([]);
    expect((await db.queryOrphaned("p", {}, [], [])).rows).toEqual([]);
    await expect(db.reorder(board, ids.slice(1))).rejects.toThrow("every saved view");
    first.db.run(
      "CREATE TRIGGER reject_view BEFORE UPDATE ON board_views WHEN json_extract(old.body,'$.title')='work' BEGIN SELECT RAISE(ABORT,'write failure'); END",
    );
    await expect(db.reorder(board, [...ids].reverse())).rejects.toThrow("write failure");
    expect(await second.list(board)).toEqual(saved);
    first.db.run("DROP TRIGGER reject_view");
    await db.reorder(board, [...ids].reverse());
    expect((await db.list(board)).map((row) => row.id)).toEqual([...ids].reverse());
    await second.update("p", ids[1]!, { settings: { ...draft("").settings, displayProperties: ["age"] } });
    expect(await db.clean(saved[1]!, draft(""))).toBeNull();
    expect((await db.remove("p", ids[1]!))?.defaultView?.default_view_id).toBe(ids[1]!);
    expect(await second.getDefault(board)).toBeNull();
    const removed = await Promise.allSettled([db.remove("p", ids[0]!), second.remove("p", ids[2]!)]);
    expect(removed.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(await second.list(board)).toHaveLength(1);
    expect((await db.getDefault(native))?.default_view_id).toBe("builtin");
    await first.projectsDBService.hardDelete("p");
    expect(await db.listProject("p")).toEqual([]);
    expect(await db.listDefaults("p")).toEqual([]);
    expect(await db.listDefaults("q")).toHaveLength(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
