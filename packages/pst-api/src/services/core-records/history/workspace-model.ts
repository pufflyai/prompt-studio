import type {
  JsonValue,
  RecordModelExpression,
  RecordModelInput,
  RecordModelPredicate,
  RecordReadModelBundle,
  RecordReadModelPlan,
} from "pst-api-contracts/extension-kernel";
import { archivedField, workspaceList } from "./history-list-plans";

const field = (field: string): RecordModelExpression => ({ field });
const literal = (literal: JsonValue): RecordModelExpression => ({ literal });
const operation = (
  op: Extract<RecordModelExpression, { op: string }>["op"],
  ...args: RecordModelExpression[]
): RecordModelExpression => ({ op, args });
const key = (path: string[], type: "string" | "number" = "string") => ({ type, role: "key" as const, path });
const boolean = (expression: RecordModelExpression, path?: string[]) => ({
  type: "boolean" as const,
  ...(path && { path }),
  derive: { kind: "expression" as const, expression },
});
const equal = (field: string, value: RecordModelInput): RecordModelPredicate => ({ field, op: "eq", value });
const plan = (lookup: string | undefined, live: string): RecordReadModelPlan => ({
  model: "workspaces",
  parameters: {
    project: { type: "string" },
    user: { type: "string" },
    localDevice: { type: "string" },
    ...(lookup && { key: { type: "string" as const } }),
  },
  fields: ["snapshot"],
  where: {
    all: [
      equal("projectId", { parameter: "project" }),
      equal("userId", { parameter: "user" }),
      equal("snapshotAvailable", true),
      equal(live, true),
      ...(lookup ? [equal(lookup, { parameter: "key" })] : []),
      { field: "sourceDevice", op: "ne", value: { parameter: "localDevice" } },
    ],
  },
  orderBy: [],
});

/** Host-only metadata selectors; full snapshots remain private derived file values. */
export const historyWorkspaceModel: RecordReadModelBundle = {
  id: "core.history-workspace-reads",
  version: 2,
  models: {
    workspaces: {
      kinds: ["history-workspace"],
      fields: {
        projectId: key(["projectId"]),
        userId: key(["userId"]),
        sourceDevice: key(["deviceId"]),
        entityId: key(["entityId"]),
        sourceRevision: key(["revision"], "number"),
        hasBody: boolean(operation("isObject", { variable: "value" }), ["row"]),
        snapshotAvailable: boolean(
          operation(
            "and",
            field("hasBody"),
            ...["projectId", "userId", "sourceDevice", "entityId"].map((name) => operation("isString", field(name))),
            operation("isInteger", field("sourceRevision")),
            operation("gt", field("sourceRevision"), literal(0)),
          ),
        ),
        shorthand: key(["row", "workspace_shorthand"]),
        deletedAt: key(["row", "deleted_at"]),
        pointLive: boolean(
          operation(
            "or",
            operation("eq", field("deletedAt"), literal(null)),
            operation("eq", field("deletedAt"), literal("")),
          ),
        ),
        shorthandLive: boolean(operation("eq", field("deletedAt"), literal(null))),
        archived: archivedField,
        snapshot: { type: "object", path: [] },
      },
    },
  },
  plans: {
    workspaceList,
    byId: plan("entityId", "pointLive"),
    byShorthand: plan("shorthand", "shorthandLive"),
    byEmptyShorthand: plan(undefined, "shorthandLive"),
  },
};
