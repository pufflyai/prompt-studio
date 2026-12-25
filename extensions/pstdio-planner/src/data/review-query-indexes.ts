import type {
  ExtensionStorageApi,
  JsonObject,
  RecordModelField,
  RecordModelPredicate,
  RecordModelReadAt,
  RecordModelSelection,
  RecordReadModelBundle,
} from "@pstdio/sdk/extensions";
import {
  validOutcomeHeaderExpression,
  validResponseExpression,
  validStoredRequestExpression,
} from "./review-query-expressions";

export const REVIEW_REQUESTS_COLLECTION = "planner-review-requests";
export const REVIEW_OUTCOMES_COLLECTION = "planner-review-request-outcomes";

const eq = (field: string, value: string | boolean | number): RecordModelPredicate => ({ field, op: "eq", value });
const validOutcome: RecordModelPredicate = {
  relation: "outcome",
  where: { all: [eq("valid", true), { any: [eq("kind", "cancelled"), { test: validResponseExpression }] }] },
};
export const pendingReviewRequest: RecordModelPredicate = {
  any: [{ field: "valid", op: "ne", value: true }, { not: validOutcome }],
};
export const answeredReviewRequest: RecordModelPredicate = {
  all: [
    eq("valid", true),
    {
      relation: "outcome",
      where: { all: [eq("valid", true), eq("kind", "answered"), { test: validResponseExpression }] },
    },
  ],
};
export const ticketHasPendingReview: RecordModelPredicate = { relation: "requests", where: eq("pending", 1) };
const measure = (when: RecordModelPredicate): RecordModelField => ({
  type: "number",
  derive: { kind: "condition", cases: [{ when, value: 1 }], otherwise: 0 },
});
const key = (...path: string[]): RecordModelField => ({ type: "string", role: "key", path: ["value", ...path] });
const itemKey = (prefix: string): RecordModelField => ({
  type: "string",
  role: "key",
  derive: { kind: "itemKey", prefix, codec: "project-collection-v1" },
});
const notification = { type: "boolean", path: ["value", "activityPending"] } as const;
const ticket: RecordModelPredicate = { field: "ticketId", op: "in", value: { parameter: "ticketIds" } };
const page = {
  model: "requests",
  parameters: { ticketIds: { type: "strings" } },
  fields: ["logical", "key", "ticketId", "pending", "answered"],
  where: ticket,
  orderBy: [
    { field: "requestedAt", direction: "asc" },
    { field: "logical", direction: "asc" },
  ],
  summaries: {
    total: {},
    perTicket: {
      groupBy: ["ticketId"],
      metrics: { pending: { operation: "sum", field: "pending" }, answered: { operation: "sum", field: "answered" } },
    },
  },
} as const;
const activity = (model: string) =>
  ({
    model,
    parameters: { after: { type: "string" } },
    fields: ["key"],
    where: { all: [eq("notification", true), { field: "key", op: "gt", value: { parameter: "after" } }] },
    orderBy: [{ field: "key", direction: "asc" }],
  }) as const;
const byParameter = (field: string): RecordModelPredicate => ({ field, op: "eq", value: { parameter: field } });
const nullable = { type: "string", nullable: true } as const;
export const reviewModel = {
  id: "reviews",
  version: 1,
  models: {
    requests: {
      kinds: [REVIEW_REQUESTS_COLLECTION],
      fields: {
        logical: key("id"),
        key: itemKey(REVIEW_REQUESTS_COLLECTION),
        ticketId: key("ticketId"),
        requestedAt: key("requestedAt"),
        workspaceId: key("context", "workspaceId"),
        reason: key("context", "reason"),
        relatedSessionId: key("context", "relatedSessionId"),
        valid: {
          type: "boolean",
          path: ["value"],
          derive: { kind: "expression", expression: validStoredRequestExpression },
        },
        pending: measure(pendingReviewRequest),
        answered: measure(answeredReviewRequest),
        settled: measure({ relation: "outcome" }),
        notification,
      },
      relations: { outcome: { model: "outcomes", on: [{ sourceField: "logical", targetField: "key" }] } },
    },
    outcomes: {
      kinds: [REVIEW_OUTCOMES_COLLECTION],
      fields: {
        key: itemKey(REVIEW_OUTCOMES_COLLECTION),
        kind: key("kind"),
        notification,
        valid: {
          type: "boolean",
          path: ["value"],
          derive: { kind: "expression", expression: validOutcomeHeaderExpression },
        },
      },
    },
  },
  plans: {
    page,
    open: { ...page, where: { all: [ticket, eq("pending", 1)] } },
    requestActivity: activity("requests"),
    outcomeActivity: activity("outcomes"),
    existing: {
      model: "requests",
      parameters: {
        ticketId: { type: "string" },
        reason: { type: "string" },
        workspaceId: nullable,
        relatedSessionId: nullable,
      },
      fields: ["logical"],
      orderBy: page.orderBy,
      where: {
        all: [
          byParameter("ticketId"),
          byParameter("reason"),
          byParameter("workspaceId"),
          byParameter("relatedSessionId"),
          eq("valid", true),
          eq("settled", 0),
        ],
      },
    },
  },
} as const satisfies RecordReadModelBundle;

export const withReviews = async <T>(
  storage: ExtensionStorageApi,
  plan: keyof typeof reviewModel.plans,
  args: JsonObject,
  read: (
    models: ExtensionStorageApi["records"]["readModels"],
    selection: RecordModelSelection,
    at: RecordModelReadAt,
  ) => Promise<T>,
) => {
  const models = storage.records.readModels;
  const prepared = await models.prepare({ bundle: reviewModel.id });
  try {
    const { selection, at } = await models.select({ binding: prepared.binding, plan, args });
    return await read(models, selection, at);
  } finally {
    await prepared.close();
  }
};
