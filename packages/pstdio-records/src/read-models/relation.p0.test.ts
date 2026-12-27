import { afterEach, expect, spyOn, test } from "bun:test";
import { outcome, outcomeKey, request, requestKey, reviewFixture } from "./relation.fixture";
import { observeRelationPlans } from "./relation-plans.fixture";
import { modelHash } from "./values";

const opened: Awaited<ReturnType<typeof reviewFixture>>[] = [];
const fixture = async () => {
  const f = await reviewFixture();
  opened.push(f);
  return f;
};
afterEach(async () => {
  for (const f of opened.splice(0)) await f.close();
});

for (const op of ["gt", "gte", "lt", "lte"] as const) {
  test(`maintained conditions and SQL filters use the same Unicode order for ${op}`, async () => {
    const when = { field: "key", op, value: "\uE000" };
    const plan = {
      model: "tickets",
      fields: ["key", "matches"],
      orderBy: [{ field: "key", direction: "asc" }],
    } as const;
    const f = await reviewFixture({
      id: "ordered",
      version: 1,
      models: {
        tickets: {
          kinds: ["planner/ticket"],
          fields: {
            key: { type: "string", role: "key", path: ["key"] },
            matches: {
              type: "boolean",
              derive: { kind: "condition", cases: [{ when, value: true }], otherwise: false },
            },
          },
        },
      },
      plans: { all: plan, filtered: { ...plan, where: when } },
    });
    opened.push(f);
    const keys = ["a", "\uE000", "😀"];
    await f.commit(keys.map((key, index) => ({ id: String(index), kind: "planner/ticket", value: { key } })));
    const bound = await f.prepare();
    try {
      const read = async (plan: string) => {
        const { selection } = await f.engine.select({ binding: bound.binding, plan });
        return (await f.engine.project({ selection })).rows.map((row) => row.fields);
      };
      const all = await read("all");
      expect(all.map((row) => row.key)).toEqual(keys);
      expect(all.filter((row) => row.matches)).toEqual(await read("filtered"));
    } finally {
      await bound.close();
    }
  });
}

test("canonical outcomes validate each physical request body and ignore copied outcome IDs", async () => {
  const f = await fixture();
  await f.commit([
    { id: requestKey("K"), kind: "planner/review-request", value: request("R") },
    {
      id: requestKey("decision"),
      kind: "planner/review-request",
      value: request("R", "T", {
        kind: "decision",
        questions: [{ id: "q", label: "Choice", required: true, input: { kind: "text" } }],
      }),
    },
    { id: outcomeKey("R"), kind: "planner/review-outcome", value: outcome() },
  ]);
  const bound = await f.prepare();
  const observed = observeRelationPlans(f.engine.storage.statements);
  const decoded = spyOn(f.store.idx, "get");
  const selected = await f.engine.select({ binding: bound.binding, plan: "requestsPage" });
  try {
    const rows = (await f.engine.project({ selection: selected.selection })).rows;
    expect(rows.map(({ id, fields }) => [id, fields.pending, fields.answered, fields.outcomeExists])).toEqual([
      [requestKey("K"), 0, 1, 1],
      [requestKey("decision"), 1, 0, 1],
    ]);
    expect((await f.engine.summarize({ selection: selected.selection, summary: "counts" })).metrics).toEqual({
      pending: 1,
      answered: 1,
    });
    expect(decoded).toHaveBeenCalledTimes(0);
    const metrics = observed.found.filter((entry) => entry.sql.includes(" AS m0") && entry.sql.includes("CASE WHEN"));
    expect(metrics.length).toBeGreaterThan(0);
    for (const entry of metrics) {
      expect(entry.sql).toContain('$."h"."pending"');
      expect(entry.sql).toContain('$."h"."answered"');
      expect(entry.bindings.slice(0, 2)).toEqual([modelHash(1), modelHash(1)]);
      expect(entry.details.join("\n")).not.toContain("USE TEMP B-TREE");
      expect(entry.details.join("\n")).not.toMatch(/\bitems\b/);
      expect(entry.details.join("\n")).toMatch(/SCAN rm_rows_.*USING.*INDEX/);
      console.info(JSON.stringify({ kind: "conditional-review-metric-plan", ...entry }));
    }
  } finally {
    observed.close();
    decoded.mockRestore();
  }
  await f.commit([{ id: outcomeKey("R"), kind: "planner/review-outcome" }]);
  await expect(f.engine.validate({ at: selected.at })).rejects.toThrow("model_read_stale");
  const next = await f.engine.select({ binding: bound.binding, plan: "requestsPage" });
  expect((await f.engine.project({ selection: next.selection })).rows.map((row) => row.fields.pending)).toEqual([1, 1]);
});

test("the final batch view preserves canonical pairs in both request/outcome orders and repeated puts", async () => {
  const f = await fixture();
  const bound = await f.prepare();
  for (const reverse of [false, true]) {
    const entries = [
      { id: requestKey("K"), kind: "planner/review-request", value: request("R") },
      { id: outcomeKey("R"), kind: "planner/review-outcome", value: outcome({ confirmed: false }) },
    ];
    await f.commit([
      ...(reverse ? entries.reverse() : entries),
      { id: outcomeKey("R"), kind: "planner/review-outcome", value: outcome() },
    ]);
    const selected = await f.engine.select({ binding: bound.binding, plan: "requestsPage" });
    expect((await f.engine.project({ selection: selected.selection })).rows[0].fields).toMatchObject({
      pending: 0,
      answered: 1,
    });
  }
});

test("ticket review conditions use existential pairs without multiplying duplicate ticket rows", async () => {
  const f = await fixture();
  await f.commit([
    { id: "planner:ticket/a", kind: "planner/ticket", value: { id: "T", position: "a", done: true } },
    { id: "planner:ticket/b", kind: "planner/ticket", value: { id: "T", position: "b", done: false } },
    { id: requestKey("K"), kind: "planner/review-request", value: request("R") },
  ]);
  const bound = await f.prepare();
  const selected = await f.engine.select({ binding: bound.binding, plan: "tickets" });
  const page = await f.engine.project({ selection: selected.selection });
  expect(page.rows.map((row) => row.fields.reviewRequests)).toEqual(["requested", "requested"]);
  expect((await f.engine.summarize({ selection: selected.selection, summary: "count" })).count).toBe(2);
  const source = await f.engine.select({ binding: bound.binding, plan: "ticketSubset" });
  const related = await f.engine.select({
    binding: bound.binding,
    plan: "requestsForSelection",
    args: { ticketScope: source.selection },
    at: source.at,
  });
  expect((await f.engine.project({ selection: related.selection })).rows.map((row) => row.id)).toEqual([
    requestKey("K"),
  ]);
});
