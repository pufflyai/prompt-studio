import { expect, test } from "bun:test";
import { modelFixture } from "./engine.fixture";

test("an admitted empty catalog retires its obsolete cache on close without removing source records", async () => {
  const f = await modelFixture([{ id: "source", status: "todo", position: "a" }]);
  try {
    const prepared = await f.prepare();
    await prepared.close();
    f.engine.setBundles([]);
    await f.engine.close();
    expect(f.store.idx.db.query("SELECT id FROM rm_models WHERE owner=?").all("planner")).toEqual([]);
    expect(f.store.idx.db.query("SELECT bundle FROM rm_heads WHERE owner=?").all("planner")).toEqual([]);
    expect(f.store.get("planner:000000")?.val.id).toBe("source");
  } finally {
    await f.close();
  }
});
