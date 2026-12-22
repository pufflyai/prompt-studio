import { expect, test } from "bun:test";
import { outcome, outcomeKey, request, requestKey, reviewFixture, reviewModel } from "./relation.fixture";

test("a replacement context retains its own condition dependencies after the previous live binding closes", async () => {
  const f = await reviewFixture();
  try {
    await f.commit([
      { id: "planner:ticket/T", kind: "planner/ticket", value: { id: "T", position: "a", done: true } },
      { id: requestKey("R"), kind: "planner/review-request", value: request("R") },
      { id: outcomeKey("R"), kind: "planner/review-outcome", value: outcome() },
    ]);
    const previous = await f.prepare();
    const oldSelection = await f.engine.select({ binding: previous.binding, plan: "tickets" });
    expect((await f.engine.project({ selection: oldSelection.selection })).rows[0].fields.reviewRequests).toBe(
      "answered",
    );
    f.engine.setBundles([{ ...structuredClone(reviewModel), version: 2 }]);
    const next = await f.prepare();
    const initial = await f.engine.select({ binding: next.binding, plan: "tickets" });
    expect((await f.engine.project({ selection: initial.selection })).rows[0].fields.reviewRequests).toBe("answered");
    await previous.close();
    await f.commit([{ id: outcomeKey("R"), kind: "planner/review-outcome" }]);
    const current = await f.engine.select({ binding: next.binding, plan: "tickets" });
    expect((await f.engine.project({ selection: current.selection })).rows[0].fields.reviewRequests).toBe("requested");
  } finally {
    await f.close();
  }
});

test("a source-selection join prepares its missing key column without refreshing the original date-profile token", async () => {
  const definition = structuredClone(reviewModel);
  definition.inputs = { viewer: { type: "object", source: "parameter" } };
  definition.models.tickets.fields = {
    ...definition.models.tickets.fields,
    rawDue: { type: "string", role: "key", path: ["due"] },
    due: { type: "number", derive: { kind: "date", field: "rawDue", viewerParameter: "viewer", part: "timestamp" } },
  };
  definition.plans = {
    ...definition.plans,
    ticketSubset: {
      ...definition.plans.ticketSubset,
      where: { field: "due", op: "gte", value: 0 },
    },
  };
  const f = await reviewFixture(definition);
  try {
    await f.commit([
      { id: "planner:ticket/T", kind: "planner/ticket", value: { id: "T", position: "a", due: "2026-01-01" } },
      { id: requestKey("R"), kind: "planner/review-request", value: request("R") },
    ]);
    const prepared = await f.engine.prepare({
      bundle: definition.id,
      parameters: { viewer: { locale: "en-US", timeZone: "UTC" } },
    });
    const source = await f.engine.select({ binding: prepared.binding, plan: "ticketSubset" });
    const selected = await f.engine.select({
      binding: prepared.binding,
      plan: "requestsForSelection",
      args: { ticketScope: source.selection },
      at: source.at,
    });
    expect(selected.at).toBe(source.at);
    expect((await f.engine.project({ selection: selected.selection })).rows.map((row) => row.id)).toEqual([
      requestKey("R"),
    ]);
    await f.engine.validate({ at: source.at });
  } finally {
    await f.close();
  }
});

test("duplicate pair unavailability fences its demanded ticket condition before bounded repair runs", async () => {
  const f = await reviewFixture();
  try {
    await f.commit([
      { id: "planner:ticket/T", kind: "planner/ticket", value: { id: "T", position: "a", done: true } },
      { id: requestKey("a"), kind: "planner/review-request", value: request("R") },
      { id: requestKey("b"), kind: "planner/review-request", value: request("R") },
      { id: outcomeKey("R"), kind: "planner/review-outcome", value: outcome() },
    ]);
    const binding = await f.prepare();
    const selected = await f.engine.select({ binding: binding.binding, plan: "tickets" });
    expect((await f.engine.project({ selection: selected.selection })).rows[0].fields.reviewRequests).toBe("answered");
    const profile = f.store.idx.db
      .query<{ model: string }, []>("SELECT model FROM rm_profiles WHERE owner='planner'")
      .get()!;
    await f.commit([{ id: outcomeKey("R"), kind: "planner/review-outcome", value: outcome({ confirmed: false }) }]);
    expect(
      f.store.idx.db.query<{ ready: number }, [string]>("SELECT ready FROM rm_models WHERE id=?").get(profile.model)
        ?.ready,
    ).toBe(0);
    await expect(f.engine.validate({ at: selected.at })).rejects.toThrow("model_read_stale");
    const current = await f.engine.select({ binding: binding.binding, plan: "tickets" });
    expect((await f.engine.project({ selection: current.selection })).rows[0].fields.reviewRequests).toBe("requested");
  } finally {
    await f.close();
  }
});
