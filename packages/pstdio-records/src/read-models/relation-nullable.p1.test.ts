import { expect, spyOn, test } from "bun:test";
import { modelArguments } from "./query";
import { outcomeKey, request, requestKey, reviewFixture, reviewModel } from "./relation.fixture";
import type { ModelBundle, ModelPlan } from "./types";

const handoffDefinition = (): ModelBundle => {
  const definition = structuredClone(reviewModel);
  definition.models.requests.fields = {
    ...definition.models.requests.fields,
    workspaceId: { type: "string", role: "key", path: ["context", "workspaceId"] },
    attemptId: { type: "string", role: "key", path: ["context", "attemptId"] },
    attemptRevision: { type: "number", path: ["context", "attemptRevision"] },
    relatedSessionId: { type: "string", role: "key", path: ["context", "relatedSessionId"] },
  };
  definition.plans = {
    ...definition.plans,
    reusableHandoffOne: {
      model: "requests",
      fields: ["logical"],
      parameters: {
        ticket: { type: "string" },
        reason: { type: "string" },
        workspace: { type: "string", nullable: true },
        attempt: { type: "string", nullable: true },
        revision: { type: "number", nullable: true },
        session: { type: "string", nullable: true },
      },
      where: {
        all: [
          { field: "ticketId", op: "eq", value: { parameter: "ticket" } },
          { field: "valid", op: "eq", value: true },
          { field: "reason", op: "eq", value: { parameter: "reason" } },
          { field: "workspaceId", op: "eq", value: { parameter: "workspace" } },
          {
            any: [
              { field: "attemptId", op: "eq", value: { parameter: "attempt" } },
              {
                all: [
                  {
                    any: [
                      { field: "attemptId", op: "missing" },
                      { field: "attemptId", op: "eq", value: null },
                    ],
                  },
                  { field: "workspaceId", op: "eq", value: { parameter: "attempt" } },
                ],
              },
            ],
          },
          { field: "attemptRevision", op: "eq", value: { parameter: "revision" } },
          { field: "relatedSessionId", op: "eq", value: { parameter: "session" } },
          { field: "outcomeExists", op: "eq", value: 0 },
        ],
      },
      orderBy: [
        { field: "requestedAt", direction: "asc" },
        { field: "logical", direction: "asc" },
      ],
    },
  };
  return definition;
};

test("declared nullable scalar arguments accept explicit null while omission and other types stay distinct", () => {
  const plan: ModelPlan = {
    model: "requests",
    fields: [],
    orderBy: [],
    parameters: {
      text: { type: "string", nullable: true },
      revision: { type: "number", nullable: true },
      flag: { type: "boolean", nullable: true },
      ordinary: { type: "string", optional: true },
    },
  };
  expect(modelArguments(plan, { text: null, revision: null, flag: null })).toEqual({
    text: null,
    revision: null,
    flag: null,
  });
  expect(modelArguments(plan, { text: "null", revision: 0, flag: false })).toEqual({
    text: "null",
    revision: 0,
    flag: false,
  });
  expect(() => modelArguments(plan, { revision: null, flag: false })).toThrow("Missing plan argument");
  expect(() => modelArguments(plan, { text: 0, revision: null, flag: false })).toThrow("Invalid plan argument");
  expect(() => modelArguments(plan, { text: null, revision: null, flag: false, ordinary: null })).toThrow(
    "Invalid plan argument",
  );
});

test("actual nullable handoff equality and optional-attempt alternatives keep raw outcome absence and indexed order", async () => {
  const f = await reviewFixture(handoffDefinition());
  try {
    const body = (id: string, context = {}) => ({
      ...request(id),
      context: {
        reason: "handoff",
        workspaceId: null,
        attemptRevision: null,
        sessionId: null,
        relatedSessionId: null,
        ...context,
      },
    });
    await f.commit([
      { id: requestKey("a"), kind: "planner/review-request", value: body("a") },
      { id: requestKey("b"), kind: "planner/review-request", value: body("b", { workspaceId: "null" }) },
      { id: requestKey("c"), kind: "planner/review-request", value: body("c") },
      { id: outcomeKey("c"), kind: "planner/review-outcome", value: { kind: "unreadable" } },
      { id: requestKey("d"), kind: "planner/review-request", value: body("d", { workspaceId: "attempt" }) },
      {
        id: requestKey("e"),
        kind: "planner/review-request",
        value: body("e", { workspaceId: "attempt", attemptId: "attempt", attemptRevision: 0, relatedSessionId: "0" }),
      },
    ]);
    const bound = await f.prepare();
    const statements = f.engine.storage.statements;
    const explain = statements.explain.bind(statements);
    const observed: string[][] = [];
    const plans = spyOn(statements, "explain").mockImplementation((sql, bindings) => {
      const actual = explain(sql, bindings);
      observed.push(actual.map((row) => row.detail));
      console.info(JSON.stringify({ kind: "handoff-query-plan", sql, details: actual.map((row) => row.detail) }));
      return actual;
    });
    try {
      const select = async (args: Record<string, string | number | null>) => {
        const selected = await f.engine.select({ binding: bound.binding, plan: "reusableHandoffOne", args });
        return (await f.engine.project({ selection: selected.selection, limit: 1 })).rows.map(
          (row) => row.fields.logical,
        );
      };
      expect(
        await select({ ticket: "T", reason: "handoff", workspace: null, attempt: null, revision: null, session: null }),
      ).toEqual(["a"]);
      expect(
        await select({
          ticket: "T",
          reason: "handoff",
          workspace: "attempt",
          attempt: "attempt",
          revision: null,
          session: null,
        }),
      ).toEqual(["d"]);
      expect(
        await select({
          ticket: "T",
          reason: "handoff",
          workspace: "attempt",
          attempt: "attempt",
          revision: 0,
          session: "0",
        }),
      ).toEqual(["e"]);
      for (const details of observed) {
        expect(details.join("\n")).toMatch(/SEARCH rm_rows_.*<expr>=\?/);
        expect(details.join("\n")).not.toContain("USE TEMP B-TREE");
        expect(details.join("\n")).not.toMatch(/\bitems\b/);
      }
    } finally {
      plans.mockRestore();
    }
  } finally {
    await f.close();
  }
});
