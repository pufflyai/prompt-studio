import { expect, test } from "bun:test";
import { outcome, outcomeKey, request, requestKey, reviewFixture, reviewModel } from "./relation.fixture";
import { observeRelationPlans } from "./relation-plans.fixture";

test("the actual title order profile retains a review-filter join key even when only title is projected", async () => {
  const definition = structuredClone(reviewModel);
  definition.inputs = { viewerLocale: { type: "string", source: "parameter" } };
  definition.models.tickets.fields = {
    ...definition.models.tickets.fields,
    title: { type: "string", path: ["title"] },
  };
  definition.plans = {
    ...definition.plans,
    pendingTitles: {
      model: "tickets",
      fields: ["title"],
      where: { relation: "reviews", where: { field: "pending", op: "eq", value: 1 } },
      orderBy: [
        { field: "title", direction: "asc", localeParameter: "viewerLocale" },
        { field: "position", direction: "asc" },
      ],
    },
  };
  const f = await reviewFixture(definition);
  try {
    await f.commit([
      { id: "planner:ticket/T", kind: "planner/ticket", value: { id: "T", position: "a", title: "Alpha" } },
      { id: "planner:ticket/U", kind: "planner/ticket", value: { id: "U", position: "b", title: "Beta" } },
      { id: requestKey("R"), kind: "planner/review-request", value: request("R") },
    ]);
    const binding = await f.engine.prepare({ bundle: definition.id, parameters: { viewerLocale: "en" } });
    const observed = observeRelationPlans(f.engine.storage.statements);
    try {
      const selected = await f.engine.select({ binding: binding.binding, plan: "pendingTitles" });
      expect((await f.engine.project({ selection: selected.selection, fields: ["title"] })).rows).toEqual([
        { id: "planner:ticket/T", fields: { title: "Alpha" } },
      ]);
      const queries = observed.found.filter(
        (entry) => entry.sql.includes("EXISTS(SELECT 1 FROM rm_rows_") && entry.sql.includes(" AS f0"),
      );
      expect(queries.length).toBeGreaterThan(0);
      for (const entry of queries) {
        expect(entry.details.join("\n")).not.toContain("USE TEMP B-TREE");
        expect(entry.details.join("\n")).not.toMatch(/\bitems\b/);
        expect(entry.details.join("\n")).toMatch(/SEARCH r_0 USING INDEX .*<expr>=\? AND <expr>=\?/);
        console.info(JSON.stringify({ kind: "title-review-query-plan", ...entry }));
      }
    } finally {
      observed.close();
    }
  } finally {
    await f.close();
  }
});

test("an admitted private file value beside canonical metadata conditions stays on the checked file-builder path", async () => {
  const definition = structuredClone(reviewModel);
  definition.models.requests.fields = {
    ...definition.models.requests.fields,
    title: { type: "string", path: ["title"] },
  };
  definition.plans = {
    ...definition.plans,
    selectedTitle: { ...definition.plans.requestsPage, fields: ["title", "pending", "answered"] },
  };
  const f = await reviewFixture(definition);
  try {
    await f.commit([
      { id: requestKey("R"), kind: "planner/review-request", value: request("R") },
      { id: outcomeKey("R"), kind: "planner/review-outcome", value: outcome({ confirmed: false }) },
    ]);
    const binding = await f.prepare();
    const read = async () => {
      const selected = await f.engine.select({ binding: binding.binding, plan: "selectedTitle" });
      return (await f.engine.project({ selection: selected.selection })).rows[0].fields;
    };
    expect(await read()).toEqual({ title: "Review", pending: 1, answered: 0 });
    await f.commit([
      { id: requestKey("R"), kind: "planner/review-request", value: { ...request("R"), title: "Updated review" } },
    ]);
    expect(await read()).toEqual({ title: "Updated review", pending: 1, answered: 0 });
    await f.commit([{ id: outcomeKey("R"), kind: "planner/review-outcome", value: outcome() }]);
    expect(await read()).toEqual({ title: "Updated review", pending: 0, answered: 1 });
  } finally {
    await f.close();
  }
});
