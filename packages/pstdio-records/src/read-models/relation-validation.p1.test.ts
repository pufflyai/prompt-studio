import { expect, test } from "bun:test";
import type { JsonObject } from "../core/types";
import { actor, outcome, outcomeKey, request, requestKey, reviewFixture, reviewModel } from "./relation.fixture";

test("current stored review validators preserve task/choice/optional/cancellation parity without body projections", async () => {
  const definition = structuredClone(reviewModel);
  definition.plans = {
    ...definition.plans,
    validation: {
      ...definition.plans.requestsPage,
      fields: ["logical", "ticketId", "valid", "pending", "answered", "outcomeExists"],
    },
  };
  const f = await reviewFixture(definition);
  try {
    const decision = (required: boolean, kind = "single-choice"): JsonObject => ({
      kind: "decision",
      questions: [
        {
          id: "q",
          label: "Choice",
          required,
          input: {
            kind,
            options: [
              { id: "a", label: "A" },
              { id: "b", label: "B" },
            ],
          },
        },
      ],
    });
    const cases: { id: string; body: JsonObject; reply?: JsonObject; ticket?: string | number; expected: number[] }[] =
      [
        { id: "a-task", body: { kind: "task" }, reply: outcome(), expected: [0, 1, 1] },
        { id: "b-false", body: { kind: "task" }, reply: outcome({ confirmed: false }), expected: [1, 0, 1] },
        {
          id: "c-cancelled",
          body: { kind: "task" },
          reply: { kind: "cancelled", at: "now", by: actor, reason: "No longer needed" },
          expected: [0, 0, 1],
        },
        { id: "d-choice", body: decision(true), reply: outcome({ answers: { q: "a" } }), expected: [0, 1, 1] },
        {
          id: "e-invalid-choice",
          body: decision(true),
          reply: outcome({ answers: { q: "removed" } }),
          expected: [1, 0, 1],
        },
        {
          id: "f-optional",
          body: decision(false, "text"),
          reply: outcome({ answers: { q: "  " } }),
          expected: [0, 1, 1],
        },
        {
          id: "g-required",
          body: decision(true, "text"),
          reply: outcome({ answers: { q: "  " } }),
          expected: [1, 0, 1],
        },
        {
          id: "h-multiple",
          body: decision(true, "multiple-choice"),
          reply: outcome({ answers: { q: ["a", "b"] } }),
          expected: [0, 1, 1],
        },
        {
          id: "i-duplicate",
          body: decision(true, "multiple-choice"),
          reply: outcome({ answers: { q: ["a", "a"] } }),
          expected: [1, 0, 1],
        },
        {
          id: "j-empty-extra",
          body: decision(false, "text"),
          reply: outcome({ answers: { "": "ignored", q: "" } }),
          expected: [0, 1, 1],
        },
        {
          id: "k-extra",
          body: decision(false, "text"),
          reply: outcome({ answers: { extra: "unrequested" } }),
          expected: [1, 0, 1],
        },
        { id: "l-header", body: { kind: "task" }, reply: { ...outcome(), by: null }, expected: [1, 0, 1] },
        { id: "m-numeric-ticket", body: { kind: "task" }, reply: outcome(), ticket: 42, expected: [1, 0, 1] },
        { id: "n-absent", body: { kind: "task" }, expected: [1, 0, 0] },
      ];
    await f.commit(
      cases.flatMap((entry) => [
        {
          id: requestKey(entry.id),
          kind: "planner/review-request",
          value: { ...request(entry.id, "T", entry.body), ticketId: entry.ticket ?? "T" },
        },
        ...(entry.reply ? [{ id: outcomeKey(entry.id), kind: "planner/review-outcome", value: entry.reply }] : []),
      ]),
    );
    const bound = await f.prepare();
    const selected = await f.engine.select({ binding: bound.binding, plan: "validation" });
    const page = await f.engine.project({ selection: selected.selection });
    expect(
      page.rows.map((row) => [row.fields.logical, [row.fields.pending, row.fields.answered, row.fields.outcomeExists]]),
    ).toEqual(cases.map((entry) => [entry.id, entry.expected]));
    expect(page.rows.find((row) => row.fields.logical === "m-numeric-ticket")?.fields).toMatchObject({
      ticketId: "42",
      valid: false,
    });
    const numeric = await f.engine.select({
      binding: bound.binding,
      plan: "countsForTickets",
      args: { tickets: ["42"] },
    });
    expect((await f.engine.summarize({ selection: numeric.selection, summary: "counts" })).groups).toEqual([
      { values: ["42"], count: 1, metrics: { pending: 1, answered: 0 } },
    ]);
    const metadata = f.store.idx.db
      .query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE name LIKE 'rm_rows_%' AND type='table'")
      .all();
    for (const { name } of metadata) {
      const rows = f.store.idx.db.query<{ data: string }, []>(`SELECT data FROM ${name}`).all();
      expect(rows.some((row) => row.data.includes("No longer needed") || row.data.includes("unrequested"))).toBe(false);
    }
  } finally {
    await f.close();
  }
});
