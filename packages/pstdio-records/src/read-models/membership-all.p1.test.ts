import { expect, test } from "bun:test";
import { membershipDefinition, membershipFixture } from "./membership.fixture";
import { observeRelationPlans } from "./relation-plans.fixture";

const required = {
  ...membershipDefinition,
  plans: {
    dependencies: {
      ...membershipDefinition.plans.dependencies,
      where: { field: "aliases", op: "containsAll", value: { parameter: "refs" } },
      fields: ["logical"],
    },
  },
};

test("all selected options must be present in one current posting generation", async () => {
  const f = await membershipFixture(
    [
      { item: "planner:a", value: { id: "A", position: "a", aliases: ["urgent", "api"] } },
      { item: "planner:b", value: { id: "B", position: "b", aliases: ["urgent", "urgent"] } },
      { item: "planner:c", value: { id: "C", position: "c", aliases: ["api", "urgent", "other"] } },
      { item: "planner:d", value: { id: "D", position: "d", aliases: ["api"] } },
    ],
    required,
  );
  const plans = observeRelationPlans(f.engine.storage.statements);
  try {
    const first = await f.select(["urgent", "api", "urgent"]);
    const page = await f.engine.project({ selection: first.selection, limit: 1 });
    expect(page.rows.map((r) => r.id)).toEqual(["planner:a"]);
    expect(page.after).toBeDefined();
    const next = await f.engine.project({ selection: first.selection, limit: 1, after: page.after });
    expect(next.rows.map((r) => r.id)).toEqual(["planner:c"]);
    const profiles = () => f.store.idx.db.query("SELECT model FROM rm_profile_models ORDER BY model").all();
    const beforeCount = profiles();
    expect(beforeCount.length).toBeGreaterThan(0);
    expect((await f.engine.summarize({ selection: first.selection, summary: "count" })).count).toBe(2);
    expect(profiles()).toEqual(beforeCount);
    await first.close();
    const three = await f.select(["other", "api", "urgent"]);
    expect((await f.engine.project({ selection: three.selection })).rows.map((r) => r.id)).toEqual(["planner:c"]);
    await three.close();
    await expect(f.select([])).rejects.toMatchObject({ code: "model_input_invalid" });
    const matches = plans.found.filter(({ sql }) => sql.includes("JOIN rm_member_heads"));
    expect(matches.length).toBeGreaterThan(0);
    for (const { details } of matches) {
      const text = details.join("\n");
      expect(text).toContain("SEARCH m USING");
      expect(text).toContain("SEARCH required USING PRIMARY KEY (field=? AND token=? AND item=? AND attempt=?)");
      expect(text).not.toMatch(/USE TEMP B-TREE|\bSCAN\b/);
    }
    await f.put("planner:a", { id: "A", position: "a", aliases: ["api"] });
    await f.put("planner:b", { id: "B", position: "b", aliases: ["api"] });
    const changed = await f.select(["api", "urgent"]);
    expect((await f.engine.project({ selection: changed.selection })).rows.map((r) => r.id)).toEqual(["planner:c"]);
    await changed.close();
  } finally {
    plans.close();
    await f.close();
  }
});

test("parent IDs sharing an old number drive separate ordered tag intersections", async () => {
  const plan = required.plans.dependencies;
  const definition = {
    ...required,
    plans: {
      dependencies: {
        ...plan,
        where: { all: [plan.where, { field: "shorthand", op: "in", value: ["left", "right", "right"] }] },
      },
    },
  };
  const f = await membershipFixture(
    ["right", "other", "left", "left"].map((parent, i) => ({
      item: `planner:${i}`,
      value: { id: String(i), position: String(i), shorthand: parent, aliases: i === 3 ? ["one"] : ["one", "two"] },
    })),
    definition,
  );
  const plans = observeRelationPlans(f.engine.storage.statements);
  try {
    const selected = await f.select(["one", "two"]);
    const first = await f.engine.project({ selection: selected.selection, limit: 1 });
    expect(first.rows.map((row) => row.id)).toEqual(["planner:0"]);
    expect(first.after).toBeDefined();
    const rest = await f.engine.project({ selection: selected.selection, after: first.after });
    expect(rest.rows.map((row) => row.id)).toEqual(["planner:2"]);
    expect((await f.engine.summarize({ selection: selected.selection, summary: "count" })).count).toBe(2);
    const reads = plans.found.filter(({ sql }) => sql.includes("JOIN rm_member_heads"));
    expect(reads.length).toBeGreaterThan(0);
    for (const { details } of reads) {
      expect(details.join("\n")).toContain("field=? AND token=? AND <expr>=?");
      expect(details.join("\n")).not.toMatch(/USE TEMP B-TREE|\bSCAN\b/);
    }
    await selected.close();
  } finally {
    plans.close();
    await f.close();
  }
});
