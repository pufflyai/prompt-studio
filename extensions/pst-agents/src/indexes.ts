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
    requestId: { path: ["requestId"], type: "string" },
    promptHash: { path: ["promptHash"], type: "string" },
    triggerKind: { path: ["triggerKind"], type: "string" },
    identityRevision: { path: ["identityRevision"], type: "string" },
    memoryRevision: { path: ["memoryRevision"], type: "string" },
    threadId: { path: ["threadId"], type: "string" },
    admissionKey: { path: ["admissionKey"], type: "string" },
    harness: { path: ["harness"], type: "string" },
    model: { path: ["model"], type: "string" },
  },
  equality: ["agentId", "identityRevision", "memoryRevision", "sessionId", "requestId", "threadId", "id"],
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
    // Hides unapproved snapshots left by removed memory proposals from memory history.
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
    profileGeneration: { path: ["profileGeneration"], type: "string" },
    cancelled: { path: ["cancelled"], type: "boolean" },
    jobId: { path: ["job", "id"], type: "string" },
    key: { path: ["key"], type: "string" },
    id: { path: ["id"], type: "string" },
    agentId: { path: ["agentId"], type: "string" },
    deviceId: { path: ["deviceId"], type: "string" },
    createdAt: { path: ["createdAt"], type: "string" },
  },
  equality: ["agentId", "deviceId"],
  orderBy: [{ field: "createdAt", direction: "desc" }],
} satisfies StorageRecordIndex;

// Records left by the removed memory proposals feature. The index stays so deleting a Supervisor still erases them.
export const learningIndex = {
  name: "agent-learning",
  keyPrefix: "learning:",
  fields: {
    id: { path: ["id"], type: "string" },
    agentId: { path: ["agentId"], type: "string" },
    policyRevision: { path: ["policyRevision"], type: "string" },
    createdAt: { path: ["createdAt"], type: "string" },
    mode: { path: ["mode"], type: "string" },
    cancellationPending: { path: ["cancellationPending"], type: "boolean" },
    state: { path: ["state"], type: "string" },
  },
  equality: ["agentId", "policyRevision", "state", "cancellationPending"],
  orderBy: [
    { field: "createdAt", direction: "desc" },
    { field: "id", direction: "desc" },
  ],
} satisfies StorageRecordIndex;
export const learningPolicyKey = (agentId: string) => `learning-policy:${agentId}`;
export const postIndex = {
  name: "activity-posts",
  keyPrefix: "activity-posts:",
  fields: {
    key: { path: [], type: "string", derive: { kind: "collectionKey" } },
    agentId: { path: ["agentId"], type: "string" },
  },
  equality: ["agentId"],
  orderBy: [{ field: "key", direction: "asc" }],
} satisfies StorageRecordIndex;
