import type { JsonObject, RecordModelCursor, RecordReadModelBundle, Records } from "@pstdio/sdk/extensions";

const key = (name: string) => ({ type: "string", role: "key", path: [name] }) as const;
const flag = (name: string) => ({ type: "boolean", role: "key", path: [name] }) as const;
const parameter = { type: "string" } as const;
const matches = (field: string) => ({ field, op: "eq", value: { parameter: field } }) as const;
const byAgent = matches("agentId");
const bySession = matches("sessionId");
const byThread = {
  any: [bySession, matches("threadId"), { field: "id", op: "eq", value: { parameter: "threadId" } }],
} as const;
const requested = { field: "id", op: "in", value: { parameter: "ids" } } as const;
const ids = { ids: { type: "strings" } } as const;
const agent = { agentId: parameter };
const thread = { ...agent, sessionId: parameter, threadId: parameter };
const runPage = {
  model: "runs",
  fields: ["id", "threadId", "requestId", "createdAt", "promptHash", "triggerKind", "status"],
  orderBy: [
    { field: "createdAt", direction: "desc" },
    { field: "id", direction: "desc" },
  ],
} as const;
const routinePage = {
  model: "routines",
  fields: ["id", "name", "nextDueAt"],
  orderBy: [{ field: "nextDueAt", direction: "asc" }],
} as const;
const dueConditions = [
  { field: "active", op: "eq", value: true },
  {
    all: [
      { field: "enabled", op: "eq", value: true },
      { field: "nextDueAt", op: "lte", value: { parameter: "now" } },
    ],
  },
] as const;
const deviceTime = { deviceId: parameter, now: parameter };
const onDevice = matches("deviceId");

export const activityModel = {
  id: "supervisor-activity",
  version: 1,
  models: {
    wakes: {
      kinds: ["scheduled-wakes"],
      fields: {
        id: key("id"),
        agentId: key("agentId"),
        deviceId: key("deviceId"),
        profileGeneration: key("profileGeneration"),
        cancelled: flag("cancelled"),
        jobId: { type: "string", role: "key", path: ["job", "id"] },
      },
    },
    runs: {
      kinds: ["agent-runs"],
      fields: {
        id: key("id"),
        agentId: key("agentId"),
        sessionId: key("sessionId"),
        requestId: key("requestId"),
        createdAt: key("createdAt"),
        promptHash: key("promptHash"),
        triggerKind: key("triggerKind"),
        status: key("status"),
        threadId: key("threadId"),
      },
    },
    routines: {
      kinds: ["routines"],
      fields: {
        id: key("id"),
        agentId: key("agentId"),
        deviceId: key("deviceId"),
        name: { type: "string", role: "projection", path: ["name"] },
        nextDueAt: key("nextDueAt"),
        enabled: flag("enabled"),
        active: flag("active"),
        deleting: flag("deleting"),
      },
    },
  },
  plans: {
    "queued-wakes": {
      model: "wakes",
      fields: ["id", "jobId"],
      orderBy: [{ field: "id", direction: "asc" }],
      parameters: { ...agent, deviceId: parameter, profileGeneration: parameter, jobs: { type: "strings" } },
      where: {
        all: [
          byAgent,
          onDevice,
          matches("profileGeneration"),
          { field: "cancelled", op: "missing" },
          { field: "jobId", op: "in", value: { parameter: "jobs" } },
        ],
      },
    },
    recent: { ...runPage, parameters: agent, where: byAgent },
    selected: { ...runPage, parameters: { ...agent, ...ids }, where: { all: [byAgent, requested] } },
    session: { ...runPage, parameters: { ...agent, sessionId: parameter }, where: { all: [byAgent, bySession] } },
    thread: { ...runPage, parameters: thread, where: { all: [byAgent, byThread] } },
    "selected-thread": {
      ...runPage,
      parameters: { ...thread, ...ids },
      where: { all: [byAgent, requested, byThread] },
    },
    upcoming: {
      ...routinePage,
      parameters: { ...agent, ...deviceTime },
      where: {
        all: [
          byAgent,
          onDevice,
          { field: "enabled", op: "eq", value: true },
          { field: "nextDueAt", op: "gte", value: { parameter: "now" } },
        ],
      },
    },
    due: { ...routinePage, parameters: deviceTime, where: { all: [onDevice, { any: dueConditions }] } },
    local: {
      ...routinePage,
      parameters: deviceTime,
      where: { all: [onDevice, { any: [...dueConditions, { field: "deleting", op: "eq", value: true }] }] },
    },
  },
} as const satisfies RecordReadModelBundle;

export async function activityPage(
  { readModels }: Records,
  plan: keyof typeof activityModel.plans,
  args: JsonObject,
  limit: number,
  after?: string,
) {
  const prepared = await readModels.prepare({ bundle: activityModel.id });
  try {
    const { selection } = await readModels.select({ binding: prepared.binding, plan, args });
    return await readModels.project({ selection, limit, after: after as RecordModelCursor | undefined });
  } finally {
    await prepared.close();
  }
}
