import type { StorageRecordIndex } from "@pstdio/sdk/extensions";

export const agentIndex = {
  name: "agents",
  keyPrefix: "agent:",
  fields: {
    id: { path: ["id"], type: "string" },
    name: { path: ["name"], type: "string" },
    enabled: { path: ["enabled"], type: "boolean" },
    deviceId: { path: ["deviceId"], type: "string" },
    deleting: { path: ["deleting"], type: "boolean" },
    harness: { path: ["harness", "harnessId"], type: "string" },
    model: { path: ["harness", "model"], type: "string" },
  },
  equality: ["deviceId", "id"],
  orderBy: [{ field: "name", direction: "asc" }],
} satisfies StorageRecordIndex;

export const runIndex = {
  name: "agent-runs",
  keyPrefix: "run:",
  fields: {
    id: { path: ["id"], type: "string" },
    agentId: { path: ["agentId"], type: "string" },
    createdAt: { path: ["createdAt"], type: "string" },
    status: { path: ["status"], type: "string" },
    sessionId: { path: ["sessionId"], type: "string" },
    identityRevision: { path: ["identityRevision"], type: "string" },
    memoryRevision: { path: ["memoryRevision"], type: "string" },
    threadId: { path: ["threadId"], type: "string" },
    admissionKey: { path: ["admissionKey"], type: "string" },
    harness: { path: ["harness"], type: "string" },
    model: { path: ["model"], type: "string" },
  },
  equality: ["agentId", "identityRevision", "memoryRevision", "sessionId", "threadId", "id"],
  orderBy: [
    { field: "createdAt", direction: "desc" },
    { field: "id", direction: "desc" },
  ],
} satisfies StorageRecordIndex;

export const memoryIndex = {
  name: "memory-revisions",
  keyPrefix: "memory:",
  fields: {
    key: { path: [], type: "string", derive: { kind: "collectionKey" } },
    agentId: { path: ["agentId"], type: "string" },
    visible: {
      path: ["pendingLearning"],
      type: "boolean",
      derive: {
        kind: "expression",
        expression: { op: "not", args: [{ op: "eq", args: [{ variable: "value" }, { literal: true }] }] },
      },
    },
    createdAt: { path: ["createdAt"], type: "string" },
  },
  equality: ["agentId", "visible"],
  orderBy: [{ field: "createdAt", direction: "desc" }],
} satisfies StorageRecordIndex;

export const identityIndex = {
  ...memoryIndex,
  name: "identity-revisions",
  keyPrefix: "identity:",
} satisfies StorageRecordIndex;

export const externalWorkspaceIndex = {
  name: "external-workspaces",
  keyPrefix: "external-workspace:",
  fields: {
    key: { path: ["key"], type: "string" },
    agentId: { path: ["agentId"], type: "string" },
    identityRevision: { path: ["identityRevision"], type: "string" },
    memoryRevision: { path: ["memoryRevision"], type: "string" },
  },
  equality: ["agentId", "identityRevision", "memoryRevision"],
  orderBy: [{ field: "key", direction: "asc" }],
} satisfies StorageRecordIndex;

export const channelApprovalIndex = {
  name: "channel-approvals",
  keyPrefix: "external-policy:",
  fields: {
    agentId: { path: ["agentId"], type: "string" },
    channelId: { path: ["channelId"], type: "string" },
  },
  equality: ["agentId"],
  orderBy: [{ field: "channelId", direction: "asc" }],
} satisfies StorageRecordIndex;

// Keep wake keys with Supervisor history so retrying an old key cannot run a new task.
export const scheduledWakeIndex = {
  name: "scheduled-wakes",
  keyPrefix: "scheduled-wake:",
  fields: {
    key: { path: ["key"], type: "string" },
    id: { path: ["id"], type: "string" },
    agentId: { path: ["agentId"], type: "string" },
    deviceId: { path: ["deviceId"], type: "string" },
    createdAt: { path: ["createdAt"], type: "string" },
  },
  equality: ["agentId", "deviceId"],
  orderBy: [{ field: "createdAt", direction: "desc" }],
} satisfies StorageRecordIndex;
