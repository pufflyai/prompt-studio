import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyRecord } from "../core/merge";
import type { JsonObject } from "../core/types";
import { openStore } from "../store/store";
import { ReadModelEngine } from "./engine";
import {
  validOutcomeHeaderExpression,
  validResponseExpression,
  validStoredRequestExpression,
} from "./review-expressions.fixture";
import type { ModelBundle, ModelPredicate } from "./types";

export const key = (prefix: string, value: string) =>
  `planner:${prefix}/${Array.from({ length: value.length }, (_, i) => value.charCodeAt(i).toString(16).padStart(4, "0")).join("")}`;
export const requestKey = (value: string) => key("review-request", value);
export const outcomeKey = (value: string) => key("review-outcome", value);
const eq = (field: string, value: string | number | boolean): ModelPredicate => ({ field, op: "eq", value });
const validOutcome: ModelPredicate = {
  relation: "outcome",
  where: { all: [eq("valid", true), { any: [eq("kind", "cancelled"), { test: validResponseExpression }] }] },
};
const pending: ModelPredicate = { any: [{ field: "valid", op: "ne", value: true }, { not: validOutcome }] };
const answered: ModelPredicate = {
  all: [
    eq("valid", true),
    {
      relation: "outcome",
      where: { all: [eq("valid", true), eq("kind", "answered"), { test: validResponseExpression }] },
    },
  ],
};
const condition = (when: ModelPredicate) => ({
  type: "number" as const,
  derive: { kind: "condition" as const, cases: [{ when, value: 1 }], otherwise: 0 },
});

export const reviewModel: ModelBundle = {
  id: "reviews",
  version: 1,
  models: {
    tickets: {
      kinds: ["planner/ticket"],
      fields: {
        logical: { type: "string", role: "key", path: ["id"] },
        position: { type: "string", role: "key", path: ["position"] },
        done: { type: "boolean", path: ["done"] },
        reviewRequests: {
          type: "string",
          role: "key",
          derive: {
            kind: "condition",
            cases: [
              { when: { relation: "reviews", where: eq("pending", 1) }, value: "requested" },
              { when: { relation: "reviews", where: eq("answered", 1) }, value: "answered" },
            ],
            otherwise: "",
          },
        },
      },
      relations: { reviews: { model: "requests", on: [{ sourceField: "logical", targetField: "ticketId" }] } },
    },
    requests: {
      kinds: ["planner/review-request"],
      fields: {
        logical: { type: "string", role: "key", path: ["id"] },
        ticketId: { type: "string", role: "key", path: ["ticketId"], derive: { kind: "string" } },
        requestedAt: { type: "string", role: "key", path: ["requestedAt"] },
        affectedAction: { type: "string", role: "key", path: ["context", "affectedAction"] },
        reason: { type: "string", role: "key", path: ["context", "reason"] },
        valid: { type: "boolean", path: [], derive: { kind: "expression", expression: validStoredRequestExpression } },
        pending: condition(pending),
        answered: condition(answered),
        outcomeExists: condition({ relation: "outcome" }),
        one: { type: "number", derive: { kind: "expression", expression: { literal: 1 } } },
      },
      relations: {
        outcome: { model: "outcomes", on: [{ sourceField: "logical", targetField: "requestKey" }] },
        ticket: { model: "tickets", on: [{ sourceField: "ticketId", targetField: "logical" }] },
      },
    },
    outcomes: {
      kinds: ["planner/review-outcome"],
      fields: {
        requestKey: {
          type: "string",
          role: "key",
          derive: { kind: "itemKey", prefix: "planner:review-outcome/", codec: "utf16hex-v1" },
        },
        kind: { type: "string", role: "key", path: ["kind"] },
        valid: { type: "boolean", path: [], derive: { kind: "expression", expression: validOutcomeHeaderExpression } },
      },
    },
  },
  plans: {
    requestsPage: {
      model: "requests",
      fields: ["logical", "ticketId", "pending", "answered", "outcomeExists"],
      orderBy: [
        { field: "requestedAt", direction: "asc" },
        { field: "logical", direction: "asc" },
      ],
      summaries: {
        counts: {
          metrics: {
            pending: { operation: "sum", field: "one", when: eq("pending", 1) },
            answered: { operation: "sum", field: "one", when: eq("answered", 1) },
          },
        },
      },
    },
    countsForTickets: {
      model: "requests",
      parameters: { tickets: { type: "strings" } },
      fields: ["ticketId", "pending", "answered"],
      where: { field: "ticketId", op: "in", value: { parameter: "tickets" } },
      orderBy: [],
      summaries: {
        counts: {
          groupBy: ["ticketId"],
          metrics: {
            pending: { operation: "sum", field: "pending" },
            answered: { operation: "sum", field: "answered" },
          },
        },
      },
    },
    pendingForTicket: {
      model: "requests",
      parameters: { ticket: { type: "string" } },
      fields: ["logical"],
      where: { all: [{ field: "ticketId", op: "eq", value: { parameter: "ticket" } }, eq("pending", 1)] },
      orderBy: [
        { field: "requestedAt", direction: "asc" },
        { field: "logical", direction: "asc" },
      ],
    },
    tickets: {
      model: "tickets",
      fields: ["logical", "reviewRequests"],
      orderBy: [{ field: "position", direction: "asc" }],
      summaries: { count: {} },
    },
    ticketSubset: {
      model: "tickets",
      fields: ["logical"],
      where: eq("done", true),
      orderBy: [{ field: "position", direction: "asc" }],
    },
    requestsForSelection: {
      model: "requests",
      parameters: { ticketScope: { type: "selection", model: "tickets", plans: ["ticketSubset"] } },
      fields: ["logical", "ticketId"],
      where: { relation: "ticket", selectionParameter: "ticketScope" },
      orderBy: [
        { field: "requestedAt", direction: "asc" },
        { field: "logical", direction: "asc" },
      ],
    },
  },
};

export const actor = { type: "human", id: "h", displayName: "Human" };
export const request = (id: string, ticketId = "T", body: JsonObject = { kind: "task" }): JsonObject => ({
  id,
  ticketId,
  title: "Review",
  instructions: "Complete this task",
  requestedAt: "2026-01-01",
  requestedBy: actor,
  context: { reason: null, workspaceId: null, sessionId: null, relatedSessionId: null, attemptRevision: null },
  request: body,
});
export const outcome = (response: JsonObject = { confirmed: true }): JsonObject => ({
  kind: "answered",
  at: "2026-01-02",
  by: actor,
  requestId: "copied-ignored",
  response,
});
export const reviewFixture = async (definition = reviewModel) => {
  const home = await mkdtemp(join(tmpdir(), "ps1496-relations-"));
  const schema = { "planner/ticket": {}, "planner/review-request": {}, "planner/review-outcome": {} };
  let store = openStore({ path: join(home, "records.db"), schema });
  let engine = new ReadModelEngine({ store, owner: "planner", bundles: [definition], valueRoot: join(home, "values") });
  const commit = async (entries: { id: string; kind: string; value?: JsonObject }[]) => {
    store.commit({
      puts: entries.map(({ id, kind, value }) => ({
        ...emptyRecord(id, kind),
        val: value ?? {},
        vdeleted: value === undefined,
      })),
    });
    await store.durable();
  };
  return {
    home,
    get store() {
      return store;
    },
    get engine() {
      return engine;
    },
    commit,
    prepare: () => engine.prepare({ bundle: definition.id }),
    async reopen() {
      await engine.close();
      store.close();
      store = openStore({ path: join(home, "records.db"), schema });
      engine = new ReadModelEngine({ store, owner: "planner", bundles: [definition], valueRoot: join(home, "values") });
    },
    async close() {
      try {
        await engine.close();
      } finally {
        store.close();
        await rm(home, { recursive: true, force: true });
      }
    },
  };
};
