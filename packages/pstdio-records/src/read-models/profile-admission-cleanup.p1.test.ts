import { expect, spyOn, test } from "bun:test";
import { localeProfileDefinition } from "./profile-definitions.fixture";
import { profileFixture } from "./profiles.fixture";
import { ModelStatements } from "./statements";

test("failed pre-register locale admission is reclaimed after its final owner releases (bug class 6)", async () => {
  const definition = localeProfileDefinition();
  const f = await profileFixture(definition, [{ id: "one", title: "One", position: "a", archived: false }], {
    viewerLocale: "en",
  });
  const get = ModelStatements.prototype.get;
  const trace = spyOn(ModelStatements.prototype, "get").mockImplementation(get);
  try {
    const prepared = await f.engine.prepareRevision(
      definition,
      { parameters: { viewerLocale: "en" } },
      { admit: false },
    );
    f.engine.storage.profiles.state.initialize();
    f.engine.storage.profiles.dictionary.initialize();
    f.store.idx.db.exec(
      "CREATE TEMP TRIGGER fail_dictionary_admission BEFORE INSERT ON rm_dictionary_generations BEGIN SELECT RAISE(ABORT,'dictionary admission unavailable'); END",
    );
    try {
      await expect(f.engine.select({ binding: prepared.binding, plan: "all" })).rejects.toThrow(
        "dictionary admission unavailable",
      );
    } finally {
      f.store.idx.db.exec("DROP TRIGGER fail_dictionary_admission");
    }
    await prepared.close();
    await f.engine.collectValues();
    expect(
      f.store.idx.db.query<{ n: number }, []>("SELECT count(*) AS n FROM rm_profiles WHERE owner='planner'").get()?.n,
    ).toBe(0);
    const sql = trace.mock.calls.find(([sql]) => sql.includes("SELECT logical FROM rm_profiles WHERE owner=?"))?.[0];
    expect(sql).toBeString();
    const details = f.engine.storage.statements.explain(sql!, ["planner", ""]).map((row) => row.detail);
    expect(details.join("\n")).toContain("owner=? AND logical>?");
    expect(details.join("\n")).not.toMatch(/SCAN rm_profiles|USE TEMP B-TREE/);
    console.log(JSON.stringify({ actualEmptyProfileAdmissionExplain: { sql, bindings: ["planner", ""], details } }));
    expect(f.store.get("planner:000000")?.val.title).toBe("One");
  } finally {
    trace.mockRestore();
    await f.close();
  }
});
