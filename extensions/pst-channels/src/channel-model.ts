import type { ExtensionStorageApi, JsonObject, RecordModelCursor, RecordReadModelBundle } from "@pstdio/sdk/extensions";
import { channelKinds } from "./channel-records";

const bindingsFields = {
  channelId: { path: ["channelId"], type: "string", role: "key" },
  enabled: { path: ["enabled"], type: "boolean", role: "key" },
  generation: { path: ["generation"], type: "number", role: "key" },
  sessionId: { path: ["sessionId"], type: "string", role: "key" },
  mentionsOnly: { path: ["mentionsOnly"], type: "boolean", role: "key" },
  harnessId: { path: ["harness", "harnessId"], type: "string", role: "projection" },
  model: { path: ["harness", "model"], type: "string", role: "projection" },
  agentId: { path: ["agentTarget", "agentId"], type: "string", role: "key" },
  pendingActivation: { path: ["pendingRetirement", "enableAfterRetirement"], type: "boolean", role: "key" },
  retiringGeneration: { path: ["pendingRetirement", "previous", "generation"], type: "number", role: "key" },
} as const;
const inboxFields = {
  id: { path: ["id"], type: "string", role: "key" },
  teamId: { path: ["teamId"], type: "string", role: "key" },
  eventId: { path: ["eventId"], type: "string", role: "key" },
  channelId: { path: ["channelId"], type: "string", role: "key" },
  generation: { path: ["generation"], type: "number", role: "key" },
  threadTs: { path: ["threadTs"], type: "string", role: "key" },
  messageTs: { path: ["messageTs"], type: "string", role: "key" },
  createdAt: { path: ["createdAt"], type: "number", role: "key" },
  conversationId: { path: ["conversationId"], type: "string", role: "key" },
  status: { path: ["status"], type: "string", role: "key" },
  diagnostic: { path: ["diagnostic"], type: "string", role: "projection" },
  waitingForDeliveryId: { path: ["waitingForDeliveryId"], type: "string", role: "key" },
  sessionId: { path: ["sessionId"], type: "string", role: "key" },
  requestId: { path: ["requestId"], type: "string", role: "key" },
  priorSessionId: { path: ["priorSessionId"], type: "string", role: "key" },
} as const;
const deliveriesFields = {
  id: { path: ["id"], type: "string", role: "key" },
  teamId: { path: ["target", "teamId"], type: "string", role: "key" },
  destination: { path: ["destination"], type: "string", role: "projection" },
  revision: { path: ["revision"], type: "number", role: "key" },
  status: { path: ["status"], type: "string", role: "key" },
  grantRevision: { path: ["grantRevision"], type: "string", role: "key" },
  mirrorPending: { path: ["mirrorPending"], type: "boolean", role: "key" },
  inboundId: { path: ["post", "inboundId"], type: "string", role: "key" },
  targetTeam: { path: ["target", "teamId"], type: "string", role: "key" },
  targetChannel: { path: ["target", "channelId"], type: "string", role: "key" },
  alertSource: { path: ["alertSource"], type: "string", role: "key" },
  uploadTs: { path: ["uploadTs"], type: "string", role: "key" },
  receipt: { path: ["receipt"], type: "string", role: "key" },
  streamAction: { path: ["streamAction"], type: "string", role: "projection" },
  error: { path: ["error"], type: "string", role: "projection" },
  retryAt: { path: ["retryAt"], type: "number", role: "key" },
  createdAt: { path: ["createdAt"], type: "number", role: "key" },
} as const;

const text = { type: "string" } as const;
const numeric = { type: "number" } as const;
const by = (field: string, op: "eq" | "lt" | "lte" | "gt" = "eq") =>
  ({ field, op, value: { parameter: field } }) as const;
const eq = (field: string, value: string | boolean) => ({ field, op: "eq", value }) as const;
const populated = (field: string) => ({ field, op: "notEmpty" }) as const;
const status = (...value: string[]) => ({ field: "status", op: "in", value }) as const;
const team = { teamId: text };
const conversation = { conversationId: text };
const request = { requestId: text };
const at = { createdAt: numeric };
const inbox = {
  model: "inbox",
  fields: ["id"],
  orderBy: [
    { field: "createdAt", direction: "asc" },
    { field: "messageTs", direction: "asc" },
  ],
} as const;
const binding = {
  model: "bindings",
  fields: ["channelId"],
  orderBy: [{ field: "channelId", direction: "asc" }],
} as const;
const delivery = { model: "deliveries", fields: ["id"], orderBy: [{ field: "createdAt", direction: "desc" }] } as const;
const queue = {
  ...delivery,
  fields: ["id", "createdAt"],
  orderBy: [
    { field: "createdAt", direction: "asc" },
    { field: "id", direction: "asc" },
  ],
} as const;
const sameTime = { all: [by("createdAt"), by("id", "gt")] } as const;
const later = by("createdAt", "gt");
const work = { ...inbox, fields: ["id", "conversationId"] } as const;
export const activeStatuses = ["queued", "submitting", "submitted", "replying"] as const;
const active = status(...activeStatuses);
const uncertain = eq("status", "uncertain");
const settled = { relation: "delivery", where: status("delivered", "abandoned") } as const;
const ready = { any: [active, { all: [uncertain, settled] }] } as const;
const confirmed = [by("receipt"), eq("status", "delivered")] as const;
const granted = [by("teamId"), populated("grantRevision")] as const;
const retry = [eq("status", "failed"), populated("retryAt")] as const;

const channelModel = {
  id: "channels",
  version: 3,
  models: {
    inbox: {
      kinds: ["inbox"],
      fields: inboxFields,
      relations: {
        delivery: { model: "deliveries", on: [{ sourceField: "waitingForDeliveryId", targetField: "id" }] },
      },
    },
    bindings: { kinds: ["bindings"], fields: bindingsFields },
    deliveries: { kinds: ["deliveries"], fields: deliveriesFields },
  },
  plans: {
    ready: { ...work, where: ready },
    teamReady: { ...work, parameters: team, where: { all: [by("teamId"), ready] } },
    conversationReady: { ...work, parameters: conversation, where: { all: [by("conversationId"), ready] } },
    teamConversationReady: {
      ...work,
      parameters: { ...conversation, ...team },
      where: { all: [by("conversationId"), by("teamId"), ready] },
    },
    capacity: {
      ...inbox,
      fields: ["channelId", "generation", "status"],
      parameters: team,
      where: { all: [by("teamId"), { any: [active, uncertain] }] },
    },
    earlier: {
      ...inbox,
      parameters: { ...conversation, ...at },
      where: { all: [by("conversationId"), uncertain, by("createdAt", "lt")] },
    },
    source: {
      ...inbox,
      parameters: { channelId: text, generation: numeric, ...at },
      where: { all: [by("channelId"), by("generation"), by("createdAt", "lt")] },
    },
    conversations: {
      ...inbox,
      fields: ["id", "channelId", "threadTs", "status", "diagnostic", "sessionId", "priorSessionId"],
    },
    sessionOwner: {
      ...inbox,
      parameters: { sessionId: text, ...request },
      where: { all: [by("sessionId"), by("requestId")] },
    },
    priorOwner: {
      ...inbox,
      parameters: { ...conversation, ...request, ...at },
      where: { all: [by("conversationId"), by("requestId"), by("createdAt", "lte")] },
    },
    bindings: { ...binding, fields: Object.keys(bindingsFields) },
    retiring: { ...binding, fields: ["channelId", "generation"], where: populated("retiringGeneration") },
    configured: { ...binding, where: { any: [eq("enabled", true), eq("pendingActivation", true)] } },
    supervisors: { ...binding, where: populated("agentId") },
    supervisor: { ...binding, parameters: { agentId: text }, where: by("agentId") },
    deliveries: { ...delivery, fields: Object.keys(deliveriesFields), where: populated("createdAt") },
    interrupted: { ...delivery, where: eq("status", "sending") },
    occurrence: {
      ...delivery,
      parameters: { receipt: text, alertSource: text },
      where: { all: [...confirmed, by("alertSource")] },
    },
    root: {
      ...delivery,
      parameters: { receipt: text, targetTeam: text, targetChannel: text },
      where: { all: [...confirmed, by("targetTeam"), by("targetChannel")] },
    },
    reaction: {
      ...delivery,
      parameters: { messageTs: text, targetTeam: text, targetChannel: text },
      where: {
        all: [
          {
            any: [
              { field: "receipt", op: "eq", value: { parameter: "messageTs" } },
              { field: "uploadTs", op: "eq", value: { parameter: "messageTs" } },
            ],
          },
          by("targetTeam"),
          by("targetChannel"),
          eq("status", "delivered"),
        ],
      },
    },
    mirrors: { ...delivery, where: eq("mirrorPending", true) },
    posts: {
      ...delivery,
      parameters: { inboundId: text },
      where: { all: [by("inboundId"), { any: [status("queued", "sending"), { all: retry }] }] },
    },
    queued: { ...queue, parameters: team, where: { all: [...granted, eq("status", "queued")] } },
    queuedSameTime: {
      ...queue,
      orderBy: [{ field: "id", direction: "asc" }],
      parameters: { ...team, ...at, id: text },
      where: { all: [...granted, eq("status", "queued"), sameTime] },
    },
    retryableSameTime: {
      ...queue,
      orderBy: [{ field: "id", direction: "asc" }],
      parameters: { ...team, retryAt: numeric, ...at, id: text },
      where: { all: [...granted, ...retry, by("retryAt", "lte"), sameTime] },
    },
    queuedAfter: {
      ...queue,
      parameters: { ...team, ...at },
      where: { all: [...granted, eq("status", "queued"), later] },
    },
    retryableAfter: {
      ...queue,
      parameters: { ...team, retryAt: numeric, ...at },
      where: { all: [...granted, ...retry, by("retryAt", "lte"), later] },
    },
    retryable: {
      ...queue,
      parameters: { ...team, retryAt: numeric },
      where: { all: [...granted, ...retry, by("retryAt", "lte")] },
    },
  },
} as const satisfies RecordReadModelBundle;

export const channelStorage = { kinds: channelKinds, readModels: [channelModel] };
export async function channelPage(
  { records: { readModels } }: ExtensionStorageApi,
  plan: keyof typeof channelModel.plans,
  args: JsonObject,
  limit: number,
  after?: string,
) {
  const prepared = await readModels.prepare({ bundle: channelModel.id });
  try {
    const { selection } = await readModels.select({ binding: prepared.binding, plan, args });
    return await readModels.project({ selection, limit, after: after as RecordModelCursor | undefined });
  } finally {
    await prepared.close();
  }
}
