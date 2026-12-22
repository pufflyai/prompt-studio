import { expect, spyOn, test } from "bun:test";
import { localeProfileDefinition } from "./profile-definitions.fixture";
import { profileFixture } from "./profiles.fixture";
import { ModelStatements } from "./statements";

test("ordinary locale class replacement preserves surviving slots and uses indexed point/retirement paths (bug class 6)", async () => {
  const f = await profileFixture(
    localeProfileDefinition(),
    ["D", "B", "F", "A", "C", "E", "G"].map((title, index) => ({
      id: title,
      title,
      position: String(index),
      archived: false,
    })),
    { viewerLocale: "en" },
  );
  const get = ModelStatements.prototype.get;
  const trace = spyOn(ModelStatements.prototype, "get").mockImplementation(get);
  try {
    const prepared = await f.prepare();
    await f.engine.select({ binding: prepared.binding, plan: "all" });
    const nodes = () =>
      f.store.idx.db
        .query<{ id: number; slot: string; gen: string; sha256: string }, []>(
          "SELECT n.id,n.slot,n.gen,n.sha256 FROM rm_dictionary_nodes n JOIN rm_dictionaries h ON h.gen=n.gen ORDER BY n.id",
        )
        .all();
    const before = nodes();
    await f.put("planner:000000", { id: "D", title: "I", position: "0", archived: false });
    const selected = await f.engine.select({ binding: prepared.binding, plan: "all" });
    const after = nodes();
    expect(after.some((node) => node.id === before[0]!.id)).toBe(false);
    for (const node of before.slice(1)) expect(after.find((entry) => entry.id === node.id)?.slot).toBe(node.slot);
    expect(
      (await f.engine.project({ selection: selected.selection, fields: ["logical"] })).rows.map(
        (row) => row.fields.logical,
      ),
    ).toEqual(["A", "B", "C", "E", "F", "G", "D"]);
    f.engine.setBundles([]);
    await f.engine.reconcileCatalog(() => {});
    await prepared.close();
    await f.engine.collectValues();
    const shapes = [
      { contains: "SELECT * FROM rm_dictionary_nodes WHERE gen=? AND id=?", bindings: [before[0]!.gen, before[0]!.id] },
      { contains: "SELECT use_id FROM rm_dictionary_uses WHERE attempt=?", bindings: [""] },
      { contains: "SELECT id AS model FROM rm_models WHERE owner=? AND id>?", bindings: ["planner", ""] },
      {
        contains: "SELECT key FROM rm_dictionaries WHERE owner=? AND key>? ORDER BY key LIMIT 500",
        bindings: ["planner", ""],
      },
    ];
    const observations = shapes.map(({ contains, bindings }) => {
      const sql = trace.mock.calls.find(([sql]) => sql.includes(contains))?.[0];
      expect(sql).toBeString();
      const details = f.engine.storage.statements.explain(sql!, bindings).map((row) => row.detail);
      expect(details.some((detail) => /SEARCH .*USING (?:COVERING )?(?:INDEX|PRIMARY KEY)/.test(detail))).toBe(true);
      expect(details.join("\n")).not.toMatch(
        /USE TEMP B-TREE|SCAN rm_dictionary_nodes|SCAN rm_dictionary_uses|SCAN rm_profile_models|SCAN rm_dictionaries/,
      );
      return { sql, bindings, details };
    });
    console.log(JSON.stringify({ actualProfileMetadataExplain: observations }));
    expect(f.store.get("planner:000000")?.val.title).toBe("I");
  } finally {
    trace.mockRestore();
    await f.close();
  }
});
