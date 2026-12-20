import type { RecordModelField, RecordModelPredicate, RecordReadModelPlan } from "pst-api-contracts/extension-kernel";

const rowKey = (name: string): RecordModelField => ({ type: "string", role: "key", path: ["row", name] });
const later = (a: string, b: string): RecordModelField => ({
  type: "string",
  role: "key",
  derive: {
    kind: "expression",
    expression: { op: "if", args: [{ op: "gt", args: [{ field: a }, { field: b }] }, { field: a }, { field: b }] },
  },
});
export const sessionListFields = {
  created: rowKey("created_at"),
  updated: rowKey("updated_at"),
  started: rowKey("last_request_started"),
  ended: rowKey("last_request_ended"),
  modified: later("created", "updated"),
  requested: later("started", "modified"),
  lastActivity: later("ended", "requested"),
  agent: rowKey("agent"),
  status: rowKey("status"),
  workspace: rowKey("workspace_id"),
} satisfies Record<string, RecordModelField>;
export const archivedField: RecordModelField = { type: "boolean", path: ["row", "archived"] };
const string = { type: "string" } as const;
const flag = { type: "boolean" } as const;
const parameters = { project: string, user: string, localDevice: string, includeArchived: flag, afterId: string };
// Every plan requires snapshotAvailable=true, so comparing it with a flag enables an optional filter.
const skipIf = (parameter: string, condition: RecordModelPredicate): RecordModelPredicate => ({
  any: [{ field: "snapshotAvailable", op: "eq", value: { parameter } }, condition],
});
const scope: RecordModelPredicate[] = [
  { field: "projectId", op: "eq", value: { parameter: "project" } },
  { field: "userId", op: "eq", value: { parameter: "user" } },
  { field: "sourceDevice", op: "ne", value: { parameter: "localDevice" } },
  { field: "snapshotAvailable", op: "eq", value: true },
  skipIf("includeArchived", { not: { field: "archived", op: "eq", value: true } }),
];
export const workspaceList: RecordReadModelPlan = {
  model: "workspaces",
  fields: ["snapshot"],
  parameters: { ...parameters, shorthand: string, anyShorthand: flag },
  where: {
    all: [
      ...scope,
      { field: "shorthandLive", op: "eq", value: true },
      { field: "entityId", op: "gt", value: { parameter: "afterId" } },
      skipIf("anyShorthand", { field: "shorthand", op: "eq", value: { parameter: "shorthand" } }),
    ],
  },
  orderBy: [{ field: "entityId", direction: "asc" }],
};
const sessionList = (order: string): RecordReadModelPlan => ({
  model: "sessions",
  fields: ["snapshot"],
  parameters: {
    ...parameters,
    afterTime: string,
    first: flag,
    agent: string,
    workspace: string,
    ids: { type: "strings" },
    allIds: flag,
    status: { type: "strings" },
    allStatuses: flag,
    createdFrom: string,
    createdTo: string,
    updatedFrom: string,
    anyAgent: flag,
    anyWorkspace: flag,
    noEnd: flag,
    noStart: flag,
    noUpdate: flag,
  },
  where: {
    all: [
      ...scope,
      skipIf("first", {
        any: [
          { field: order, op: "lt", value: { parameter: "afterTime" } },
          {
            all: [
              { field: order, op: "eq", value: { parameter: "afterTime" } },
              { field: "entityId", op: "lt", value: { parameter: "afterId" } },
            ],
          },
        ],
      }),
      skipIf("anyAgent", { field: "agent", op: "eq", value: { parameter: "agent" } }),
      skipIf("anyWorkspace", { field: "workspace", op: "eq", value: { parameter: "workspace" } }),
      skipIf("allIds", { field: "entityId", op: "in", value: { parameter: "ids" } }),
      skipIf("allStatuses", { field: "status", op: "in", value: { parameter: "status" } }),
      skipIf("noStart", { field: "created", op: "gte", value: { parameter: "createdFrom" } }),
      skipIf("noEnd", { field: "created", op: "lte", value: { parameter: "createdTo" } }),
      skipIf("noUpdate", { field: "updated", op: "gte", value: { parameter: "updatedFrom" } }),
    ],
  },
  orderBy: [
    { field: order, direction: "desc" },
    { field: "entityId", direction: "desc" },
  ],
});
export const sessionLists = {
  created: sessionList("created"),
  updated: sessionList("updated"),
  lastActivity: sessionList("lastActivity"),
};
