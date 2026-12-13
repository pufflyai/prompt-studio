import { expect, spyOn, test } from "bun:test";
import { compileModelBundle } from "./compiler";
import { membershipFixture } from "./membership.fixture";
import { navigationMembershipDefinition } from "./membership-navigation.fixture";
import { observeRelationPlans } from "./relation-plans.fixture";
import { modelNullRankSql, modelOrderValueSql, modelValueSql } from "./sql";
import { ModelValueIO } from "./value-file-io";

const assertNavigationPlans = (
  plans: ReturnType<typeof observeRelationPlans>,
  indexes: ReadonlyMap<string, string>,
) => {
  for (const entry of plans.found)
    if (
      entry.sql.includes("JOIN rm_member_heads") ||
      entry.sql.includes(" AS f0") ||
      entry.sql.includes("FROM rm_member_attempts") ||
      entry.sql.includes("SELECT field,token,item FROM rm_members_")
    )
      console.info(
        JSON.stringify({
          kind: "navigation-membership-plan",
          ...entry,
          indexes: entry.details.flatMap((detail) => {
            const name = detail.match(/USING (?:COVERING )?INDEX (rm_member_range_[a-f0-9]+)/)?.[1];
            return name ? [{ name, sql: indexes.get(name) }] : [];
          }),
        }),
      );

  const member = plans.found.filter((entry) => entry.sql.includes("JOIN rm_member_heads"));
  expect(member.length).toBeGreaterThan(0);
  for (const entry of member) {
    const detail = entry.details.join("\n");
    expect(detail).toMatch(/SEARCH m USING (?:COVERING )?INDEX rm_member_range_[a-f0-9]+ \(field=\? AND token=\?/);
    expect(detail).toContain("SEARCH h USING PRIMARY KEY (model=? AND item=?)");
    expect(detail).toMatch(/SEARCH rm_rows_[a-f0-9]+ USING PRIMARY KEY \(item=\?\)/);
    expect(detail).not.toMatch(/USE TEMP B-TREE|\bitems\b/);
    const indexName = detail.match(/USING (?:COVERING )?INDEX (rm_member_range_[a-f0-9]+)/)![1];
    const index = indexes.get(indexName)!;
    const active = entry.sql.includes('$."h"."active"');
    expect(
      index.slice(index.indexOf("(")).startsWith(`(field,token,${active ? `${modelValueSql("h", "active")},` : ""}`),
    ).toBe(true);
    if (entry.sql.includes('$."v"."position"')) {
      expect(index).toContain(`${modelNullRankSql("position")} asc`);
      expect(index).toContain(
        `${modelOrderValueSql(compileModelBundle("planner", navigationMembershipDefinition).models.ticket, "position")} asc`,
      );
    }
    if (entry.sql.includes("m.tie>?")) expect(detail).toContain("tie>?");
  }
  const scalar = plans.found.filter(
    (entry) => entry.sql.includes(" AS f0") && !entry.sql.includes("JOIN rm_member_heads"),
  );
  for (const field of ["logical", "shorthand", "parent"]) {
    const sought = scalar.filter((entry) => entry.sql.includes(`${modelValueSql("h", field)} = ?`));
    expect(sought.length).toBeGreaterThan(0);
    for (const entry of sought) {
      expect(entry.details.join("\n")).toMatch(/SEARCH rm_rows_.*USING (?:COVERING )?INDEX .*<expr>=\?/);
      expect(entry.details.join("\n")).not.toContain("USE TEMP B-TREE");
    }
  }
  const work = plans.found.filter(
    (entry) => entry.sql.includes("FROM rm_member_attempts") && entry.sql.includes("state<>1"),
  );
  const retirement = plans.found.filter(
    (entry) => entry.sql.includes("SELECT field,token,item FROM rm_members_") && entry.sql.includes("WHERE attempt=?"),
  );
  expect(work.length).toBeGreaterThan(0);
  expect(retirement.length).toBeGreaterThan(0);
  for (const entry of work) expect(entry.details.join("\n")).toContain("USING COVERING INDEX rm_member_work (model=?)");
  for (const entry of retirement)
    expect(entry.details.join("\n")).toMatch(/USING COVERING INDEX rm_member_attempt_.*\(attempt=\?\)/);
  const dirty = plans.found.filter(
    (entry) => entry.sql === "SELECT item,version FROM rm_dirty WHERE model=? ORDER BY item LIMIT ?",
  );
  const owners = plans.found.filter((entry) =>
    entry.sql.includes("SELECT id AS model FROM rm_models WHERE owner=? AND id>?"),
  );
  expect(dirty.length).toBeGreaterThan(0);
  expect(owners.length).toBeGreaterThan(0);
  for (const entry of dirty) expect(entry.details.join("\n")).toContain("rm_dirty USING PRIMARY KEY (model=?)");
  for (const entry of owners) expect(entry.details.join("\n")).toContain("rm_models_owner (owner=? AND id>?)");
  for (const entry of [...dirty, ...owners])
    console.info(JSON.stringify({ kind: "navigation-maintenance-plan", ...entry }));
};

test("relationship pages, physical unions and posting retirement use their actual indexed shapes (bug class 6)", async () => {
  const f = await membershipFixture(
    [
      {
        item: "planner:a",
        value: {
          id: "A",
          shorthand: "T-1",
          parentId: "P",
          position: "a",
          aliases: ["old", 7],
          dependsOn: " P ",
          content: "# Private A",
        },
      },
      {
        item: "planner:b",
        value: {
          id: "B",
          shorthand: "T-2",
          parentId: "P",
          position: "b",
          aliases: ["old"],
          dependsOn: ["P", "T-parent"],
          content: "# Private B",
        },
      },
      {
        item: "planner:c",
        value: {
          id: "C",
          shorthand: "T-3",
          parentId: "P",
          position: "c",
          archived: true,
          aliases: ["old"],
          dependsOn: ["P"],
          content: "# Private C",
        },
      },
    ],
    navigationMembershipDefinition,
  );
  try {
    const prepared = await f.engine.prepare({ bundle: "navigation" });
    const plans = observeRelationPlans(f.engine.storage.statements);
    const reads = spyOn(f.store.idx, "get");
    const values = spyOn(f.engine.storage.values, "lease");
    try {
      const children = await f.engine.select({ binding: prepared.binding, plan: "children", args: { parent: "P" } });
      const first = await f.engine.project({ selection: children.selection, limit: 1 });
      expect(first.rows.map((row) => row.fields.logical)).toEqual(["A"]);
      expect(
        (await f.engine.project({ selection: children.selection, after: first.after, limit: 1 })).rows[0].fields
          .logical,
      ).toBe("B");
      const dependent = await f.engine.select({
        binding: prepared.binding,
        plan: "dependents",
        args: { refs: ["P", "T-parent"] },
      });
      const dependentPage = await f.engine.project({ selection: dependent.selection, fields: ["logical"], limit: 1 });
      expect(dependentPage.rows[0].fields.logical).toBe("A");
      expect(
        (
          await f.engine.project({ selection: dependent.selection, fields: ["logical"], after: dependentPage.after })
        ).rows.map((row) => row.fields.logical),
      ).toEqual(["B"]);
      expect((await f.engine.summarize({ selection: dependent.selection, summary: "count" })).count).toBe(2);
      const union = await f.engine.select({
        binding: prepared.binding,
        plan: "dependencies",
        args: { refs: ["A", "T-2", "old"] },
      });
      expect(
        (await f.engine.project({ selection: union.selection, fields: ["logical"], limit: 2 })).rows.map(
          (row) => row.fields.logical,
        ),
      ).toEqual(["A", "B"]);
      expect((await f.engine.summarize({ selection: union.selection, summary: "count" })).count).toBe(3);
      const ids = await f.engine.select({ binding: prepared.binding, plan: "byLogicalIds", args: { ids: ["B", "A"] } });
      expect(
        (await f.engine.project({ selection: ids.selection, fields: ["logical"] })).rows.map(
          (row) => row.fields.logical,
        ),
      ).toEqual(["A", "B"]);
      expect(reads).not.toHaveBeenCalled();
      expect(values).not.toHaveBeenCalled();
      expect(
        (await f.engine.project({ selection: union.selection, fields: ["title"], limit: 1 })).rows[0].fields.title,
      ).toBe("Private A");
      expect(values).toHaveBeenCalledTimes(1);
      await f.put("planner:b", {
        id: "B",
        shorthand: "T-2",
        parentId: "P",
        position: "0",
        aliases: ["new"],
        dependsOn: ["P"],
      });
      const changed = await f.engine.select({
        binding: prepared.binding,
        plan: "dependencies",
        args: { refs: ["old"] },
      });
      expect(
        (await f.engine.project({ selection: changed.selection, fields: ["logical"] })).rows.map(
          (row) => row.fields.logical,
        ),
      ).toEqual(["A", "C"]);
      const indexes = new Map(
        f.store.idx.db
          .query<{ name: string; sql: string }, []>(
            "SELECT name,sql FROM sqlite_schema WHERE type='index' AND name GLOB 'rm_member_range_*'",
          )
          .all()
          .map((row) => [row.name, row.sql]),
      );
      f.engine.setBundles([]);
      await f.engine.reconcileCatalog(() => {});
      await prepared.close();
      await f.engine.collectValues();
      assertNavigationPlans(plans, indexes);
      expect(f.store.idx.db.query<{ n: number }, []>("SELECT count(*) AS n FROM rm_member_heads").get()?.n).toBe(0);
      expect(f.store.idx.db.query<{ n: number }, []>("SELECT count(*) AS n FROM rm_member_attempts").get()?.n).toBe(0);
    } finally {
      plans.close();
      reads.mockRestore();
      values.mockRestore();
    }
  } finally {
    await f.close();
  }
});

test("empty relationship references do not demand a posting layout or hydrate private values", async () => {
  const f = await membershipFixture([{ item: "planner:a", value: { id: "A", position: "a", aliases: ["old"] } }]);
  try {
    const prepared = await f.engine.prepare({ bundle: "navigation" });
    const published = spyOn(ModelValueIO.prototype, "publish");
    try {
      const selected = await f.engine.select({ binding: prepared.binding, plan: "dependencies", args: { refs: [] } });
      expect((await f.engine.project({ selection: selected.selection })).rows).toEqual([]);
      expect((await f.engine.summarize({ selection: selected.selection, summary: "count" })).count).toBe(0);
      expect(published).not.toHaveBeenCalled();
      expect(f.store.idx.db.query("SELECT 1 FROM sqlite_schema WHERE name='rm_member_heads'").get()).toBeNull();
    } finally {
      published.mockRestore();
    }
    await prepared.close();
  } finally {
    await f.close();
  }
});
