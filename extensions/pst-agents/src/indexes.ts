import type { StorageRecordIndex } from "@pstdio/sdk/extensions";

export const agentIndex = {
  name: "agents",
  keyPrefix: "agent:",
  fields: {
    id: { path: ["id"], type: "string" },
    name: { path: ["name"], type: "string" },
    enabled: { path: ["enabled"], type: "boolean" },
    deviceId: { path: ["deviceId"], type: "string" },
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
    threadId: { path: ["threadId"], type: "string" },
    admissionKey: { path: ["admissionKey"], type: "string" },
    harness: { path: ["harness"], type: "string" },
    model: { path: ["model"], type: "string" },
  },
  equality: ["agentId", "sessionId", "threadId", "id"],
  orderBy: [
    { field: "createdAt", direction: "desc" },
    { field: "id", direction: "desc" },
  ],
} satisfies StorageRecordIndex;

export const memoryIndex = {
  name: "memory-revisions",
  keyPrefix: "memory:",
  fields: {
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
