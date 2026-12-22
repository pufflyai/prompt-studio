import type { RecordModelExpression, RecordReadModelBundle } from "pst-api-contracts/extension-kernel";
import { archivedField, sessionListFields, sessionLists } from "./history-list-plans";

const field = (field: string): RecordModelExpression => ({ field });
const operation = (
  op: Extract<RecordModelExpression, { op: string }>["op"],
  ...args: RecordModelExpression[]
): RecordModelExpression => ({ op, args });
const key = (path: string, type: "string" | "number" = "string") => ({ type, role: "key" as const, path: [path] });
const boolean = (expression: RecordModelExpression, path?: string[]) => ({
  type: "boolean" as const,
  ...(path && { path }),
  derive: { kind: "expression" as const, expression },
});
const header = () => ({
  projectId: key("projectId"),
  userId: key("userId"),
  sourceDevice: key("deviceId"),
  entityId: key("entityId"),
  sourceRevision: key("revision", "number"),
});
const available = (body: boolean) =>
  boolean(
    operation(
      "and",
      ...(body ? [field("hasBody")] : []),
      ...["projectId", "userId", "sourceDevice", "entityId"].map((name) => operation("isString", field(name))),
      operation("isInteger", field("sourceRevision")),
      operation("gt", field("sourceRevision"), { literal: 0 }),
    ),
  );

/** Scalar metadata locates published values; full snapshots remain in the existing private file store. */
export const historySessionModel: RecordReadModelBundle = {
  id: "core.history-session-reads",
  version: 2,
  models: {
    sessions: {
      kinds: ["history-session"],
      fields: {
        ...header(),
        hasBody: boolean(operation("isObject", { variable: "value" }), ["row"]),
        snapshotAvailable: available(true),
        archived: archivedField,
        ...sessionListFields,
        snapshot: { type: "object", path: [] },
      },
    },
    queues: {
      kinds: ["history-queue"],
      fields: {
        ...header(),
        snapshotAvailable: available(false),
        snapshot: { type: "object", path: [] },
      },
    },
  },
  plans: {
    ...sessionLists,
    sessionById: {
      model: "sessions",
      parameters: {
        project: { type: "string" },
        user: { type: "string" },
        localDevice: { type: "string" },
        key: { type: "string" },
      },
      fields: ["snapshot"],
      where: {
        all: [
          { field: "projectId", op: "eq", value: { parameter: "project" } },
          { field: "userId", op: "eq", value: { parameter: "user" } },
          { field: "snapshotAvailable", op: "eq", value: true },
          { field: "entityId", op: "eq", value: { parameter: "key" } },
          { field: "sourceDevice", op: "ne", value: { parameter: "localDevice" } },
        ],
      },
      orderBy: [],
    },
    queueBySessionSource: {
      model: "queues",
      parameters: {
        project: { type: "string" },
        user: { type: "string" },
        sourceDevice: { type: "string" },
        key: { type: "string" },
      },
      fields: ["snapshot"],
      where: {
        all: [
          { field: "projectId", op: "eq", value: { parameter: "project" } },
          { field: "userId", op: "eq", value: { parameter: "user" } },
          { field: "snapshotAvailable", op: "eq", value: true },
          { field: "entityId", op: "eq", value: { parameter: "key" } },
          { field: "sourceDevice", op: "eq", value: { parameter: "sourceDevice" } },
        ],
      },
      orderBy: [],
    },
  },
};
