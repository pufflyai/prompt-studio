import type { StorageRecordIndex } from "@pstdio/sdk/extensions";

export const agentIndex = {
  name: "agents",
  keyPrefix: "agent:",
  fields: {
    id: { path: ["id"], type: "string" },
    name: { path: ["name"], type: "string" },
    deviceId: { path: ["deviceId"], type: "string" },
    deleting: { path: ["deleting"], type: "boolean" },
    harness: { path: ["harness", "harnessId"], type: "string" },
    model: { path: ["harness", "model"], type: "string" },
  },
  equality: ["deviceId"],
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
    harness: { path: ["harness"], type: "string" },
    model: { path: ["model"], type: "string" },
  },
  equality: ["agentId", "identityRevision", "memoryRevision"],
  orderBy: [{ field: "createdAt", direction: "desc" }],
} satisfies StorageRecordIndex;

export const memoryIndex = {
  name: "memory-revisions",
  keyPrefix: "memory:",
  fields: {
    key: { path: [], type: "string", derive: { kind: "collectionKey" } },
    agentId: { path: ["agentId"], type: "string" },
    createdAt: { path: ["createdAt"], type: "string" },
  },
  equality: ["agentId"],
  orderBy: [{ field: "createdAt", direction: "desc" }],
} satisfies StorageRecordIndex;

export const identityIndex = {
  ...memoryIndex,
  name: "identity-revisions",
  keyPrefix: "identity:",
} satisfies StorageRecordIndex;
