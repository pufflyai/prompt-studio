import { expect, test } from "bun:test";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { localeProfileDefinition } from "./profile-definitions.fixture";
import { profileFixture } from "./profiles.fixture";

for (const operation of ["project", "summary", "cursor"] as const)
  test(`${operation} rechecks its extra locale witness after exact repair at an unchanged scalar read`, async () => {
    const f = await profileFixture(
      localeProfileDefinition(),
      ["A", "B", "C"].map((title, index) => ({
        id: title,
        title,
        position: String(index),
        archived: false,
      })),
      { viewerLocale: "en" },
    );
    try {
      const prepared = await f.prepare();
      const scalar = await f.engine.select({ binding: prepared.binding, plan: "ids" });
      const selected = await f.engine.select({ binding: prepared.binding, plan: "all", at: scalar.at });
      const after =
        operation === "cursor"
          ? (await f.engine.project({ selection: selected.selection, fields: ["logical"], limit: 1 })).after
          : undefined;
      if (operation === "cursor") expect(after).toBeString();
      const representative = f.store.idx.db
        .query<{ sha256: string }, []>(
          `SELECT n.sha256 FROM rm_dictionaries h JOIN rm_dictionary_generations g ON g.gen=h.gen
        JOIN rm_dictionary_nodes n ON n.gen=g.gen AND n.id=g.root LIMIT 1`,
        )
        .get()!;
      await unlink(join(f.root, representative.sha256.slice(0, 2), `${representative.sha256}.value`));
      const cursor = after ? { after } : {};
      const reading =
        operation === "summary"
          ? f.engine.summarize({ selection: selected.selection, summary: "count" })
          : f.engine.project({ selection: selected.selection, fields: ["draft"], ...cursor });
      await expect(reading).rejects.toMatchObject({ code: "model_read_stale" });
      await expect(f.engine.validate({ at: scalar.at })).resolves.toBeUndefined();
      const fresh = await f.engine.select({ binding: prepared.binding, plan: "all", at: scalar.at });
      expect(
        (await f.engine.project({ selection: fresh.selection, fields: ["logical"] })).rows.map(
          (row) => row.fields.logical,
        ),
      ).toEqual(["A", "B", "C"]);
      await prepared.close();
    } finally {
      await f.close();
    }
  });
