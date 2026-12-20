import { expect, test } from "bun:test";
import { outcome, outcomeKey, request, requestKey, reviewFixture, reviewModel } from "./relation.fixture";
import { observeRelationPlans } from "./relation-plans.fixture";

const requests = reviewModel.models.requests!;
const lookup = { type: "string", role: "key", lookup: { relation: "outcome", field: "kind" } } as const;
const definition = {
  ...reviewModel,
  models: { ...reviewModel.models, requests: { ...requests, fields: { ...requests.fields, state: lookup } } },
  plans: {
    answered: {
      model: "requests",
      fields: ["logical", "state"],
      where: { field: "state", op: "eq", value: "answered" },
      orderBy: [{ field: "logical", direction: "asc" }],
      summaries: { count: {} },
    },
  },
} as const;
test.each([
  true,
  false,
])("canonical lookups reindex on target changes, deletion and reopen (file fields %s)", async (files) => {
  const base = definition.models.requests;
  const withFiles = { ...base, fields: { ...base.fields, title: { type: "string", path: ["title"] } as const } };
  const f = await reviewFixture({
    ...definition,
    models: { ...definition.models, requests: files ? withFiles : base },
  });
  const first = { id: requestKey("first"), kind: "planner/review-request", value: request("first") };
  const other = { id: requestKey("other"), kind: "planner/review-request", value: request("other") };
  const target = { id: outcomeKey("first"), kind: "planner/review-outcome" };
  const read = async () => {
    const ready = await f.prepare();
    try {
      const { selection } = await f.engine.select({ binding: ready.binding, plan: "answered" });
      const page = await f.engine.project({ selection });
      expect((await f.engine.summarize({ selection, summary: "count" })).count).toBe(page.rows.length);
      return page.rows.map((row) => row.fields);
    } finally {
      await ready.close();
    }
  };
  const trace = observeRelationPlans(f.engine.storage.statements);
  try {
    await f.commit([first, other]);
    expect(await read()).toEqual([]);
    await f.commit([{ ...target, value: { ...outcome(), requestId: "other" } }]);
    const expected = [{ logical: "first", state: "answered" }];
    expect(await read()).toEqual(expected);
    await f.commit([{ ...target, value: { kind: "cancelled" } }]);
    expect(await read()).toEqual([]);
    const plans = trace.found.filter(({ sql }) => sql.includes(" AS k0"));
    expect(plans.length).toBeGreaterThan(0);
    for (const plan of plans) expect(plan.details.join(" ")).toMatch(/SEARCH rm_rows_\w+ USING (?:COVERING )?INDEX/);
    await f.reopen();
    await f.commit([{ ...target, value: outcome() }]);
    expect(await read()).toEqual(expected);
    await f.commit([target]);
    expect(await read()).toEqual([]);
  } finally {
    trace.close();
    await f.close();
  }
});
test("lookup rejects ambiguous relations, incompatible fields and extra source paths", async () => {
  const f = await reviewFixture();
  try {
    for (const invalid of [
      { ...lookup, lookup: { relation: "ticket", field: "logical" } },
      { ...lookup, type: "number" },
      { ...lookup, path: ["id"] },
      { ...lookup, lookup: { relation: "outcome", field: "missing" } },
    ]) {
      const model = { ...requests, fields: { ...requests.fields, state: invalid } };
      expect(() =>
        f.engine.validateDefinition({ ...definition, models: { ...definition.models, requests: model } }),
      ).toThrow();
    }
  } finally {
    await f.close();
  }
});
