import type { StoragePredicate, StorageRecordIndex } from "@pstdio/sdk/extensions";
export const routineIndex = {
  name: "routines",
  keyPrefix: "routine:",
  fields: {
    id: { path: ["id"], type: "string" },
    name: { path: ["name"], type: "string" },
    time: { path: ["time"], type: "string" },
    timezone: { path: ["timezone"], type: "string" },
    lastEvaluatedAt: { path: ["lastEvaluatedAt"], type: "string" },
    successfulCheckpoint: { path: ["successfulCheckpoint"], type: "string" },
    agentId: { path: ["agentId"], type: "string" },
    deviceId: { path: ["deviceId"], type: "string" },
    nextDueAt: { path: ["nextDueAt"], type: "string" },
    active: { path: ["active"], type: "boolean" },
    deleting: { path: ["deleting"], type: "boolean" },
    enabled: { path: ["enabled"], type: "boolean" },
  },
  equality: ["agentId", "deviceId", "active", "enabled", "deleting"],
  orderBy: [{ field: "nextDueAt", direction: "asc" }],
} satisfies StorageRecordIndex;
export function visibleRoutines(agentId: string): StoragePredicate {
  return {
    all: [{ field: "agentId", op: "eq", value: agentId }, { not: { field: "deleting", op: "eq", value: true } }],
  };
}

export const occurrenceIndex = {
  name: "routine-occurrences",
  keyPrefix: "occurrence:",
  fields: {
    id: { path: ["id"], type: "string" },
    routineId: { path: ["routineId"], type: "string" },
    dueAt: { path: ["dueAt"], type: "string" },
    reason: { path: ["reason"], type: "string" },
    status: { path: ["status"], type: "string" },
  },
  equality: ["routineId"],
  orderBy: [{ field: "dueAt", direction: "desc" }],
} satisfies StorageRecordIndex;
