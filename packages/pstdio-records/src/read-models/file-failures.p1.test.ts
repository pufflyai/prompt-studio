import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { compileModelBundle } from "./compiler";
import { definitionModel, fileModelFixture } from "./file-model.fixture";
import { modelTable } from "./sql";
import { ModelValueUnavailable } from "./value-file-io";

test("failed SQLite publication keeps the previous value reference and retries the actual canonical revision", async () => {
  const f = await fileModelFixture([{ id: "only", position: 0, body: { label: "Before" } }]);
  try {
    const previous = await f.select();
    const old = f.valuePath("planner:000000", "body");
    const table = modelTable(compileModelBundle("planner", definitionModel).models.definition.id);
    await f.put("planner:000000", { id: "only", position: 0, body: { label: "After" } });
    f.store.idx.db.exec(`CREATE TRIGGER reject_value_publication BEFORE INSERT ON ${table}
      BEGIN SELECT RAISE(FAIL,'value publication unavailable'); END`);
    await expect(f.prepare()).rejects.toThrow("value publication unavailable");
    expect(f.valuePath("planner:000000", "body")).toBe(old);
    expect(f.store.get("planner:000000")?.val.body).toEqual({ label: "After" });
    f.store.idx.db.exec("DROP TRIGGER reject_value_publication");
    const current = await f.select();
    expect((await f.engine.project({ selection: current.selection })).rows[0]?.fields.body).toEqual({ label: "After" });
    await Promise.all([previous.close(), current.close()]);
  } finally {
    await f.close();
  }
});

test("a real SQLite reference read failure propagates without classifying canonical data as a missing value", async () => {
  const f = await fileModelFixture([{ id: "only", position: 0, body: { label: "Canonical" } }]);
  let renamed = false;
  try {
    const selected = await f.select();
    const before = f.store.get("planner:000000");
    const clock = f.engine.sourceVersion();
    f.store.idx.db.exec("ALTER TABLE rm_value_refs RENAME TO unavailable_value_refs");
    renamed = true;
    let failure: unknown;
    try {
      await f.engine.project({ selection: selected.selection });
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(ModelValueUnavailable);
    expect(String(failure)).toContain("rm_value_refs");
    expect(f.store.get("planner:000000")).toEqual(before);
    expect(f.engine.sourceVersion()).toBe(clock);
    f.store.idx.db.exec("ALTER TABLE unavailable_value_refs RENAME TO rm_value_refs");
    renamed = false;
    expect((await f.engine.project({ selection: selected.selection })).rows[0]?.fields.body).toEqual({
      label: "Canonical",
    });
    await selected.close();
  } finally {
    if (renamed) f.store.idx.db.exec("ALTER TABLE unavailable_value_refs RENAME TO rm_value_refs");
    await f.close();
  }
});

test("a corrupted derived file fails closed then rebuilds the exact unchanged canonical value", async () => {
  const body = { label: "Canonical bytes" };
  const f = await fileModelFixture([{ id: "only", position: 0, body }]);
  try {
    const selected = await f.select();
    const before = f.store.get("planner:000000");
    await writeFile(f.valuePath("planner:000000", "body"), "damaged derived cache");
    await expect(f.engine.project({ selection: selected.selection })).rejects.toBeInstanceOf(ModelValueUnavailable);
    expect(f.store.get("planner:000000")).toEqual(before);
    const repaired = await f.select();
    expect((await f.engine.project({ selection: repaired.selection })).rows[0]?.fields.body).toEqual(body);
    await Promise.all([selected.close(), repaired.close()]);
  } finally {
    await f.close();
  }
});
