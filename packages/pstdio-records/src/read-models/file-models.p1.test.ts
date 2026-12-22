import { expect, spyOn, test } from "bun:test";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { compileModelBundle } from "./compiler";
import { definitionModel, fileModelFixture } from "./file-model.fixture";
import { modelQuerySpecs } from "./query";
import { modelStringKey } from "./sql";
import { ModelValueIO, ModelValueUnavailable } from "./value-file-io";

test("an indexed definition window distinguishes exactly 500 rows from an actual overflow", async () => {
  const f = await fileModelFixture(
    Array.from({ length: 500 }, (_, position) => ({
      id: `D${position}`,
      position,
      body: { label: `Definition ${position}` },
    })),
  );
  try {
    const selected = await f.select();
    const page = await f.engine.project({ selection: selected.selection, fields: ["body"], limit: 500 });
    expect(page.rows).toHaveLength(500);
    expect(page.after).toBeUndefined();
    await selected.close();
    await f.put("planner:overflow", { id: "overflow", position: 500, body: { label: "Overflow" } });
    const overflow = await f.select();
    expect(
      (await f.engine.project({ selection: overflow.selection, fields: ["body"], limit: 500 })).after,
    ).toBeDefined();
    await overflow.close();
  } finally {
    await f.close();
  }
});

test("reopened value profiles hydrate only selected files and keep payloads out of derived SQL", async () => {
  const sentinel = "private payload \ud800 retained only in the value file";
  const f = await fileModelFixture([
    { id: "first", position: 0, body: { sentinel }, title: sentinel, choices: [sentinel] },
    { id: "second", position: 1, body: { label: "Unselected" } },
  ]);
  try {
    await (await f.prepare()).close();
    const damaged = f.valuePath("planner:000001", "body");
    const original = await readFile(damaged);
    await writeFile(damaged, "unavailable derived value");
    await f.reopen();
    let sourceDecodes = 0;
    let valueDecodes = 0;
    const read = ModelValueIO.prototype.read;
    const reading = spyOn(ModelValueIO.prototype, "read").mockImplementation(function (this: ModelValueIO, ref) {
      valueDecodes++;
      return read.call(this, ref);
    });
    const parse = JSON.parse;
    const decoding = spyOn(JSON, "parse").mockImplementation((text, reviver) => {
      if (!text.includes('"record-model-value-v1"') && text.includes('"private payload')) sourceDecodes++;
      return parse(text, reviver);
    });
    try {
      const selected = await f.select();
      const page = await f.engine.project({ selection: selected.selection, limit: 1 });
      expect(page.rows[0]?.fields).toEqual({
        logical: "first",
        body: { sentinel },
        title: sentinel,
        choices: [sentinel],
      });
      expect(sourceDecodes).toBe(0);
      expect(valueDecodes).toBe(3);
      const tables = f.store.idx.db
        .query<{ name: string }, []>("SELECT name FROM sqlite_schema WHERE type='table' AND name GLOB 'rm_*'")
        .all();
      for (const { name } of tables) {
        if (!/^rm_[a-z0-9_]+$/.test(name)) throw new Error("Unexpected derived table");
        const metadata = JSON.stringify(f.store.idx.db.query(`SELECT * FROM ${name}`).all());
        expect(metadata).not.toContain("private payload");
        expect(metadata).not.toContain(modelStringKey(sentinel));
      }
      const compiled = compileModelBundle("planner", definitionModel);
      const spec = modelQuerySpecs(
        compiled.models.definition,
        definitionModel.plans.all,
        {},
        ["item"],
        definitionModel.plans.all.orderBy,
      )[0]!;
      const plan = f.engine.query
        .explain(spec)
        .map((entry) => entry.detail)
        .join("\n");
      expect(plan).toMatch(/USING (?:COVERING )?INDEX rm_index_/);
      expect(plan).not.toContain("USE TEMP B-TREE");
      await expect(f.engine.project({ selection: selected.selection, offset: 1, limit: 1 })).rejects.toBeInstanceOf(
        ModelValueUnavailable,
      );
      expect(f.store.get("planner:000001")?.val.body).toEqual({ label: "Unselected" });
      await writeFile(damaged, original);
      await selected.close();
    } finally {
      decoding.mockRestore();
      reading.mockRestore();
    }
  } finally {
    await f.close();
  }
});

test("a lost derived value fails closed then repairs from its unchanged canonical item", async () => {
  const body = { label: "Canonical value" };
  const f = await fileModelFixture([{ id: "only", position: 0, body }]);
  try {
    const selected = await f.select();
    const before = f.store.get("planner:000000");
    await unlink(f.valuePath("planner:000000", "body"));
    await expect(f.engine.project({ selection: selected.selection })).rejects.toMatchObject({
      code: "model_not_ready",
    });
    expect(f.store.get("planner:000000")).toEqual(before);
    const repaired = await f.select();
    expect((await f.engine.project({ selection: repaired.selection })).rows[0]?.fields.body).toEqual(body);
    await Promise.all([selected.close(), repaired.close()]);
  } finally {
    await f.close();
  }
});

test("file projections preserve explicit null while typed missing values share its top-level digest", async () => {
  const f = await fileModelFixture([{ id: "one", position: 0, body: null, title: null, choices: null }]);
  try {
    const first = await f.select();
    expect((await f.engine.project({ selection: first.selection })).rows[0]?.fields).toEqual({
      logical: "one",
      body: null,
      title: null,
      choices: null,
    });
    const digest = (await f.engine.summarize({ selection: first.selection, summary: "digest" })).fingerprint;
    await f.put("planner:000000", { id: "one", position: 0, body: "invalid", title: 2, choices: {} });
    const missing = await f.select();
    expect((await f.engine.project({ selection: missing.selection })).rows[0]?.fields).toEqual({ logical: "one" });
    expect((await f.engine.summarize({ selection: missing.selection, summary: "digest" })).fingerprint).toBe(digest);
    await f.put("planner:000000", { id: "one", position: 0, body: { member: null } });
    const nested = await f.select();
    expect((await f.engine.project({ selection: nested.selection })).rows[0]?.fields.body).toEqual({ member: null });
    expect((await f.engine.summarize({ selection: nested.selection, summary: "digest" })).fingerprint).not.toBe(digest);
    await Promise.all([first.close(), missing.close(), nested.close()]);
  } finally {
    await f.close();
  }
});

test("reusing verified model files needs no additional preparation journal writes", async () => {
  const f = await fileModelFixture([{ id: "a", position: 0, title: "Shared title" }]);
  try {
    await (await f.select()).close();
    f.store.idx.db.exec(`CREATE TEMP TRIGGER reject_duplicate BEFORE INSERT ON rm_value_preparations
      BEGIN SELECT RAISE(ABORT, 'unexpected extra preparation'); END`);
    await f.put("planner:second", { id: "b", position: 1, title: "Shared title" });
    const selected = await f.select();
    const page = await f.engine.project({ selection: selected.selection, fields: ["title"], limit: 2 });
    expect(page.rows.map((row) => row.fields.title)).toEqual(["Shared title", "Shared title"]);
    await selected.close();
  } finally {
    await f.close();
  }
});
