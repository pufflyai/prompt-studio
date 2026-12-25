import { expect, spyOn, test } from "bun:test";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { emptyRecord } from "../core/merge";
import { ReadModelEngine } from "./engine";
import { localeProfileDefinition } from "./profile-definitions.fixture";
import { profileFixture } from "./profiles.fixture";
import { ModelStatements } from "./statements";

test("same-Store owners collect only their own indexed profiles while another owner retains an old physical generation", async () => {
  const f = await profileFixture(
    localeProfileDefinition(),
    [{ id: "local", title: "Local", archived: false, position: "a" }],
    { viewerLocale: "en" },
  );
  f.store.registerKinds({ "notes/ticket": {} });
  const definition = localeProfileDefinition();
  definition.models.tickets.kinds = ["notes/ticket"];
  const b = new ReadModelEngine({
    store: f.store,
    owner: "notes",
    bundles: [definition],
    valueRoot: join(f.home, "notes-values"),
  });
  const get = ModelStatements.prototype.get;
  const trace = spyOn(ModelStatements.prototype, "get").mockImplementation(get);
  try {
    for (const [id, title] of [
      ["origin", "resume"],
      ["equivalent", "résumé"],
    ])
      f.store.commit({
        puts: [{ ...emptyRecord(`notes:${id}`, "notes/ticket"), val: { id, title, position: id, archived: false } }],
      });
    await f.store.durable();
    const aBinding = await f.prepare();
    const bBinding = await b.prepare({ bundle: definition.id, parameters: { viewerLocale: "en" } });
    let selected = await b.select({ binding: bBinding.binding, plan: "all" });
    const retained = await b.projectLeased({ selection: selected.selection, fields: ["logical"] });
    try {
      const old = f.store.idx.db
        .query<{ gen: string; sha256: string }, []>(
          `SELECT n.gen,n.sha256 FROM rm_dictionaries h JOIN rm_dictionary_nodes n ON n.gen=h.gen
        WHERE h.owner='notes' ORDER BY n.id LIMIT 1`,
        )
        .get()!;
      // notes:equivalent sorts first physically, so it is the actual representative's originating row.
      const original = f.store.idx.db
        .query<{ item: string }, [string]>(
          "SELECT item FROM rm_value_refs WHERE owner='notes' AND sha256=? ORDER BY item LIMIT 1",
        )
        .get(old.sha256)!.item;
      f.store.commit({
        puts: [{ ...f.store.get(original)!, val: { id: "changed", title: "Changed", position: "0", archived: false } }],
      });
      await f.store.durable();
      selected = await b.select({ binding: bBinding.binding, plan: "all" });
      await unlink(join(f.home, "notes-values", old.sha256.slice(0, 2), `${old.sha256}.value`));
      await expect(b.project({ selection: selected.selection, fields: ["logical", "draft"] })).rejects.toMatchObject({
        code: "model_read_stale",
      });
      const fresh = await b.select({ binding: bBinding.binding, plan: "all" });
      await expect(f.engine.collectValues()).resolves.toBeUndefined();
      const sql = trace.mock.calls.find(([sql]) => sql.includes("AS model FROM rm_models"))?.[0];
      expect(sql).toBeString();
      const details = f.engine.storage.statements.explain(sql!, ["planner", ""]).map((row) => row.detail);
      expect(details.join("\n")).toContain("rm_models_owner (owner=? AND id>?)");
      expect(details.join("\n")).not.toMatch(/SCAN rm_models|SCAN p|USE TEMP B-TREE/);
      console.log(JSON.stringify({ actualProfileOwnerExplain: { sql, bindings: ["planner", ""], details } }));
      await aBinding.close();
      await f.engine.close();
      expect(
        (await b.project({ selection: fresh.selection, fields: ["title"] })).rows.map((row) => row.fields.title),
      ).toEqual(["Changed", "resume"]);
      expect(
        f.store.idx.db
          .query<{ n: number }, [string]>("SELECT count(*) AS n FROM rm_dictionary_nodes WHERE gen=?")
          .get(old.gen)?.n,
      ).toBeGreaterThan(0);
    } finally {
      retained.close();
    }
    await bBinding.close();
  } finally {
    trace.mockRestore();
    await b.close();
    await f.close();
  }
});
