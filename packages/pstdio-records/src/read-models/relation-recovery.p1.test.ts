import { expect, test } from "bun:test";
import { compileModelBundle } from "./compiler";
import { outcome, outcomeKey, request, requestKey, reviewFixture, reviewModel } from "./relation.fixture";
import { modelTable } from "./sql";

test("typed missing/null relation keys do not form a relation while an empty string key still matches", async () => {
  const definition = structuredClone(reviewModel);
  // Ordinary typed equality primitive; Planner's named ticketId String conversion is tested separately.
  definition.models.requests.fields = {
    ...definition.models.requests.fields,
    ticketId: { type: "string", role: "key", path: ["ticketId"] },
  };
  const f = await reviewFixture(definition);
  try {
    await f.commit([
      { id: "planner:ticket/null", kind: "planner/ticket", value: { id: null, position: "a", done: true } },
      { id: "planner:ticket/missing", kind: "planner/ticket", value: { position: "b", done: true } },
      { id: "planner:ticket/empty", kind: "planner/ticket", value: { id: "", position: "c", done: true } },
      { id: requestKey("null"), kind: "planner/review-request", value: { ...request("null"), ticketId: null } },
      { id: requestKey("missing"), kind: "planner/review-request", value: { ...request("missing"), ticketId: 42 } },
      { id: requestKey("empty"), kind: "planner/review-request", value: request("empty", "") },
    ]);
    const binding = await f.prepare();
    const source = await f.engine.select({ binding: binding.binding, plan: "ticketSubset" });
    const selected = await f.engine.select({
      binding: binding.binding,
      plan: "requestsForSelection",
      args: { ticketScope: source.selection },
    });
    expect((await f.engine.project({ selection: selected.selection })).rows.map((row) => row.id)).toEqual([
      requestKey("empty"),
    ]);
  } finally {
    await f.close();
  }
});

test("closed pair materializers recover current outcome edits/removal from indexed durable dirty work", async () => {
  const f = await reviewFixture();
  try {
    await f.commit([
      { id: requestKey("a"), kind: "planner/review-request", value: request("R") },
      { id: requestKey("b"), kind: "planner/review-request", value: request("R") },
      { id: outcomeKey("R"), kind: "planner/review-outcome", value: outcome() },
    ]);
    await f.prepare();
    await f.engine.close();
    await f.commit([{ id: outcomeKey("R"), kind: "planner/review-outcome", value: outcome({ confirmed: false }) }]);
    await f.reopen();
    let binding = await f.prepare();
    let selected = await f.engine.select({ binding: binding.binding, plan: "requestsPage" });
    expect((await f.engine.project({ selection: selected.selection })).rows.map((row) => row.fields.pending)).toEqual([
      1, 1,
    ]);
    await f.engine.close();
    await f.commit([{ id: outcomeKey("R"), kind: "planner/review-outcome" }]);
    await f.reopen();
    binding = await f.prepare();
    selected = await f.engine.select({ binding: binding.binding, plan: "requestsPage" });
    expect(
      (await f.engine.project({ selection: selected.selection })).rows.map((row) => row.fields.outcomeExists),
    ).toEqual([0, 0]);
    expect(f.store.idx.db.query("SELECT 1 FROM rm_related_work LIMIT 1").get()).toBeNull();
  } finally {
    await f.close();
  }
});

test("a real pair publication SQL failure rolls back the source and leaves the previous read valid", async () => {
  const f = await reviewFixture();
  try {
    await f.commit([{ id: requestKey("a"), kind: "planner/review-request", value: request("R") }]);
    const binding = await f.prepare();
    const selected = await f.engine.select({ binding: binding.binding, plan: "requestsPage" });
    const model = compileModelBundle("planner", reviewModel).models.requests;
    f.store.idx.db.exec(
      `CREATE TRIGGER fail_pair BEFORE INSERT ON ${modelTable(model.id)} BEGIN SELECT RAISE(FAIL,'pair-publication-failed'); END`,
    );
    expect(() => f.store.commit({ puts: [{ ...f.store.idx.get(requestKey("a"))!, val: request("changed") }] })).toThrow(
      "pair-publication-failed",
    );
    f.store.idx.db.exec("DROP TRIGGER fail_pair");
    await expect(f.engine.validate({ at: selected.at })).resolves.toBeUndefined();
    expect((await f.engine.project({ selection: selected.selection })).rows[0].fields.logical).toBe("R");
  } finally {
    await f.close();
  }
});
