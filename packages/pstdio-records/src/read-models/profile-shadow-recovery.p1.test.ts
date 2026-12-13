import { expect, spyOn, test } from "bun:test";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { ModelFileBuilder } from "./file-builder";
import { localeProfileDefinition } from "./profile-definitions.fixture";
import { profileFixture } from "./profiles.fixture";
import { ModelStatements } from "./statements";
import { ModelValueFiles } from "./value-files";

test("a second derived-file loss during a current-source shadow drains obsolete reservations and resumes", async () => {
  const f = await profileFixture(
    localeProfileDefinition(),
    [
      { id: "origin", title: "resume", position: "a", archived: false },
      { id: "equivalent", title: "résumé", position: "b", archived: false },
    ],
    { viewerLocale: "en" },
  );
  const statements = ModelStatements.prototype.get;
  const sqlTrace = spyOn(ModelStatements.prototype, "get").mockImplementation(statements);
  try {
    const prepared = await f.prepare();
    await f.engine.select({ binding: prepared.binding, plan: "all" });
    const old = f.store.idx.db
      .query<{ key: string; sha256: string }, []>(
        "SELECT h.key,n.sha256 FROM rm_dictionaries h JOIN rm_dictionary_nodes n ON n.gen=h.gen ORDER BY n.id LIMIT 1",
      )
      .get()!;
    await f.put("planner:000000", { id: "origin", title: "Changed", position: "a", archived: false });
    const selected = await f.engine.select({ binding: prepared.binding, plan: "all" });
    await unlink(join(f.root, old.sha256.slice(0, 2), `${old.sha256}.value`));
    let missing: string | undefined, source: ReturnType<typeof f.store.meta> | undefined;
    let shadow: { gen: string; id: number } | undefined;
    const repeated = Promise.withResolvers<string>();
    let attempts = 0;
    const step = ModelFileBuilder.prototype.step;
    const afterPage = spyOn(ModelFileBuilder.prototype, "step").mockImplementation(async function (
      this: ModelFileBuilder,
      ...args
    ) {
      const result = await step.apply(this, args);
      if (!missing) {
        const row = f.store.idx.db
          .query<{ sha256: string; gen: string; id: number }, [string]>(
            `SELECT n.sha256,n.gen,n.id FROM rm_dictionaries h JOIN rm_dictionary_nodes n ON n.gen=h.pending
          WHERE h.key=? AND EXISTS(SELECT 1 FROM rm_profile_item_uses p JOIN rm_dictionary_uses u ON u.use_id=p.use_id WHERE u.gen=n.gen AND u.node=n.id)
          ORDER BY n.id LIMIT 1`,
          )
          .get(old.key);
        if (row) {
          missing = row.sha256;
          shadow = row;
          await f.put("planner:000000", { id: "origin", title: "Alpha", position: "a", archived: false });
          source = f.store.meta();
          await unlink(join(f.root, missing.slice(0, 2), `${missing}.value`));
        }
      }
      return result;
    });
    const lease = ModelValueFiles.prototype.lease;
    const countMissing = spyOn(ModelValueFiles.prototype, "lease").mockImplementation(function (
      this: ModelValueFiles,
      ref,
      signal,
    ) {
      if (ref.sha256 === missing && ++attempts === 2) repeated.resolve("repeated the same unavailable shadow class");
      return lease.call(this, ref, signal);
    });
    const reading = f.engine.project({ selection: selected.selection, fields: ["logical", "draft"] }).then(
      () => undefined,
      (error: unknown) => error,
    );
    try {
      expect(await Promise.race([reading, repeated.promise])).toMatchObject({ code: "model_read_stale" });
      expect(source).toBeDefined();
      expect(f.store.meta()).toEqual(source!);
      const plans = [
        { contains: "SELECT id,byte_length FROM rm_dictionary_nodes", bindings: [shadow!.gen, missing!] },
        { contains: "SELECT u.use_id,p.model,p.item FROM rm_dictionary_uses u", bindings: [shadow!.gen, shadow!.id] },
      ].map(({ contains, bindings }) => {
        const sql = sqlTrace.mock.calls.find(([sql]) => sql.includes(contains))?.[0];
        expect(sql).toBeString();
        const details = f.engine.storage.statements.explain(sql!, bindings).map((row) => row.detail);
        expect(details.join("\n")).not.toMatch(/SCAN rm_dictionary_nodes|SCAN u|SCAN p|USE TEMP B-TREE/);
        expect(details.some((detail) => detail.includes("SEARCH"))).toBe(true);
        if (contains.includes("rm_dictionary_nodes"))
          expect(details.join("\n")).toContain("rm_dictionary_node_hash (gen=? AND sha256=?)");
        return { sql, bindings, details };
      });
      console.log(JSON.stringify({ actualShadowRecoveryExplain: plans }));
    } finally {
      await f.engine.close();
      afterPage.mockRestore();
      countMissing.mockRestore();
      await reading;
    }
    await f.reopen();
    const fresh = await f.select();
    expect((await f.engine.project({ selection: fresh.selection })).rows.map((row) => row.fields.title)).toEqual([
      "Alpha",
      "résumé",
    ]);
    await fresh.close();
  } finally {
    sqlTrace.mockRestore();
    await f.close();
  }
});
