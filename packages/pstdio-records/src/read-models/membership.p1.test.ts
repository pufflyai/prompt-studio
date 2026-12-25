import { expect, test } from "bun:test";
import { membershipFixture } from "./membership.fixture";

test("positive relationship unions deduplicate physical rows while preserving logical duplicates and mixed aliases", async () => {
  const privateValue = "private alias detail retained in its current file";
  const f = await membershipFixture([
    {
      item: "planner:physical-a",
      value: { id: "same", shorthand: "T-1", position: "a", aliases: [3, "old", null, { detail: privateValue }] },
    },
    { item: "planner:physical-b", value: { id: "same", shorthand: "T-2", position: "a", aliases: ["old", "old"] } },
    { item: "planner:physical-c", value: { id: "other", shorthand: "T-3", position: "b", aliases: [false, "unused"] } },
  ]);
  try {
    const selected = await f.select(["same", "T-1", "old", "old"]);
    const first = await f.engine.project({ selection: selected.selection, limit: 1 });
    const second = await f.engine.project({ selection: selected.selection, after: first.after, limit: 1 });
    expect(first.rows.map(({ id }) => id)).toEqual(["planner:physical-a"]);
    expect(first.rows[0].fields.aliases).toEqual([3, "old", null, { detail: privateValue }]);
    expect(second.rows.map(({ id }) => id)).toEqual(["planner:physical-b"]);
    expect(second.after).toBeUndefined();
    expect((await f.engine.summarize({ selection: selected.selection, summary: "count" })).count).toBe(2);
    expect((await f.engine.project({ selection: selected.selection, offset: 1 })).rows.map(({ id }) => id)).toEqual([
      "planner:physical-b",
    ]);
    for (const { name } of f.store.idx.db
      .query<{ name: string }, []>("SELECT name FROM sqlite_schema WHERE type='table' AND name GLOB 'rm_members_*'")
      .all()) {
      if (!/^rm_members_[a-f0-9]{64}$/.test(name)) throw new Error("Unexpected membership layout");
      expect(JSON.stringify(f.store.idx.db.query(`SELECT data FROM ${name}`).all())).not.toContain(privateValue);
    }
    await selected.close();
  } finally {
    await f.close();
  }
});

test("only exact string members match; missing, null, nonarrays and empty references match none", async () => {
  const f = await membershipFixture([
    { item: "planner:a", value: { id: "A", position: "a", aliases: [false, 0, { value: "old" }, "old"] } },
    { item: "planner:b", value: { id: "B", position: "b", aliases: "old" } },
    { item: "planner:c", value: { id: "C", position: "c", aliases: null } },
    { item: "planner:d", value: { id: "D", position: "d" } },
  ]);
  try {
    const exact = await f.select(["old"]);
    expect((await f.engine.project({ selection: exact.selection })).rows.map((row) => row.id)).toEqual(["planner:a"]);
    const typed = await f.select(["false", "0"]);
    expect((await f.engine.project({ selection: typed.selection })).rows).toEqual([]);
    const empty = await f.select([]);
    expect((await f.engine.project({ selection: empty.selection })).rows).toEqual([]);
    await Promise.all([exact.close(), typed.close(), empty.close()]);
  } finally {
    await f.close();
  }
});

test("clearing the last membership retires previous postings without staging an empty attempt", async () => {
  const f = await membershipFixture([{ item: "planner:a", value: { id: "a", position: "1", aliases: ["old"] } }]);
  try {
    await (await f.select(["old"])).close();
    f.store.idx.db.exec(`CREATE TEMP TRIGGER no_empty_staging BEFORE INSERT ON rm_member_attempts
       WHEN NOT EXISTS (SELECT 1 FROM rm_member_heads WHERE model=NEW.model AND item=NEW.item)
       BEGIN SELECT RAISE(ABORT,'staged empty membership'); END`);
    await f.put("planner:a", { id: "a", position: "1", aliases: [] });
    await f.put("planner:b", { id: "b", position: "2", aliases: [] });
    const result = await f.select(["old", "b"]);
    const page = await f.engine.project({ selection: result.selection, limit: 10 });
    expect(page.rows.map((r) => r.id)).toEqual(["planner:b"]);
    await result.close();
  } finally {
    await f.close();
  }
});
