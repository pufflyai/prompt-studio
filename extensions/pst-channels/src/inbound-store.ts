import type { ExtensionStorageApi, StoragePredicate, StorageRecord, StorageRecordIndex } from "@pstdio/sdk/extensions";
import type { IngressDisposition, SlackMessage } from "./slack-ingress";
import { save, schemaValue, stageDeliveryPayload } from "./store";

export type Binding = {
  schema: 1;
  generation: number;
  enabled: boolean;
  teamId: string;
  appId: string;
  channelId: string;
  senderIds: string[];
  workspaceId: string;
  replyMode?: "multipart" | "stream";
  harness?: { harnessId: string; model?: string; params?: Record<string, string | boolean> };
  agentTarget?: { agentId: string; revision: string };
};
export type InboundStatus =
  | "queued"
  | "submitting"
  | "submitted"
  | "replying"
  | "completed"
  | "failed"
  | "skipped"
  | "uncertain";
export type Inbound = Omit<SlackMessage, "text"> & {
  schema: 1;
  id: string;
  generation: number;
  conversationId: string;
  status: InboundStatus;
  createdAt: number;
  diagnostic?: string;
  waitingForDeliveryId?: string;
  sessionId?: string;
  requestId?: string;
  priorSessionId?: string;
};
export type ThreadConversation = {
  schema: 1;
  id: string;
  firstMessageId: string;
  sessionId: string;
  priorSessionId?: string;
};

const tasksInProgress = ["queued", "submitting", "submitted", "replying"] satisfies InboundStatus[];
const maxPending = 100;
export const inboxIndexes: StorageRecordIndex[] = [
  {
    name: "slack-bindings",
    keyPrefix: "binding/",
    orderBy: [{ field: "channelId", direction: "asc" }],
    fields: {
      channelId: { path: ["channelId"], type: "string" },
      enabled: { path: ["enabled"], type: "boolean" },
      generation: { path: ["generation"], type: "number" },
      harnessId: { path: ["harness", "harnessId"], type: "string" },
      model: { path: ["harness", "model"], type: "string" },
      agentId: { path: ["agentTarget", "agentId"], type: "string" },
    },
  },
  {
    name: "slack-inbox",
    keyPrefix: "ingress/",
    equality: ["status", "conversationId"],
    orderBy: [
      { field: "createdAt", direction: "asc" },
      { field: "messageTs", direction: "asc" },
    ],
    fields: {
      id: { path: ["id"], type: "string" },
      eventId: { path: ["eventId"], type: "string" },
      channelId: { path: ["channelId"], type: "string" },
      threadTs: { path: ["threadTs"], type: "string" },
      messageTs: { path: ["messageTs"], type: "string" },
      createdAt: { path: ["createdAt"], type: "number" },
      conversationId: { path: ["conversationId"], type: "string" },
      status: { path: ["status"], type: "string" },
      diagnostic: { path: ["diagnostic"], type: "string" },
      waitingForDeliveryId: { path: ["waitingForDeliveryId"], type: "string" },
      sessionId: { path: ["sessionId"], type: "string" },
      priorSessionId: { path: ["priorSessionId"], type: "string" },
    },
  },
];

const sha = (parts: string[]) => Bun.CryptoHasher.hash("sha256", JSON.stringify(parts), "hex");
export const inboundId = (message: Pick<SlackMessage, "appId" | "teamId" | "channelId" | "messageTs">) =>
  sha([message.appId, message.teamId, message.channelId, message.messageTs]);

const conversationId = (message: SlackMessage, generation: number) =>
  sha([message.appId, message.teamId, message.channelId, message.threadTs, String(generation)]);

export const readBinding = async (storage: ExtensionStorageApi, channelId: string) => {
  const record = await storage.records.read(storage.records.id(`binding/${channelId}`));
  return { record, value: schemaValue<Binding>(record) };
};

export const writeBinding = async (storage: ExtensionStorageApi, next: Binding, observed?: StorageRecord) =>
  save(storage, observed ?? (await readBinding(storage, next.channelId)).record, next);

export const readInbound = async (storage: ExtensionStorageApi, id: string) => {
  const record = await storage.records.read(storage.records.id(`ingress/${id}`));
  return { record, value: schemaValue<Inbound>(record) };
};

export const writeInbound = (storage: ExtensionStorageApi, observed: StorageRecord, next: Inbound) =>
  save(storage, observed, next);

const readyForWorker: StoragePredicate = {
  any: [
    { field: "status", op: "in", value: tasksInProgress },
    {
      all: [
        { field: "status", op: "eq", value: "uncertain" },
        {
          exists: {
            index: "deliveries",
            on: [{ sourceField: "waitingForDeliveryId", relatedField: "id" }],
            where: { field: "status", op: "in", value: ["delivered", "abandoned"] },
          },
        },
      ],
    },
  ],
};

export const pendingInbound = (storage: ExtensionStorageApi, limit: number, conversation?: string, cursor?: string) =>
  storage.records.query({
    index: "slack-inbox",
    where: conversation
      ? {
          all: [readyForWorker, { field: "conversationId", op: "eq", value: conversation }],
        }
      : readyForWorker,
    fields: ["id", "conversationId"],
    limit,
    cursor,
  });

export const allowsInbound = (
  binding: Binding | undefined,
  message: Pick<SlackMessage, "appId" | "teamId" | "channelId" | "senderId">,
) =>
  !!binding?.enabled &&
  binding.appId === message.appId &&
  binding.teamId === message.teamId &&
  binding.channelId === message.channelId &&
  binding.senderIds.includes(message.senderId);

const threadDisposition = async (storage: ExtensionStorageApi, message: SlackMessage) => {
  if (message.messageTs === message.threadTs) {
    return message.channelId.startsWith("D") || message.kind === "app_mention" ? "accept" : "ignored";
  }
  const root = await readInbound(storage, inboundId({ ...message, messageTs: message.threadTs }));
  // Slack can deliver the reply before a backpressured root is retried.
  return root.value ? "accept" : "retry";
};

export const acceptInbound = async (
  storage: ExtensionStorageApi,
  message: SlackMessage,
): Promise<IngressDisposition> => {
  const id = inboundId(message);
  const existing = await readInbound(storage, id);
  if (existing.value) return "persisted";
  const { value: binding } = await readBinding(storage, message.channelId);
  if (!binding || !allowsInbound(binding, message)) return "ignored";
  const disposition = await threadDisposition(storage, message);
  if (disposition !== "accept") return disposition;
  const clock = await storage.records.read(storage.records.id("slack-inbox-clock"));
  const previous = schemaValue<{ schema: 1; lastAcceptedAt: number }>(clock);
  const pending = await pendingInbound(storage, maxPending);
  if (pending.records.length >= maxPending) return "retry";
  const { text, ...identity } = message;
  const asset = await stageDeliveryPayload(storage, text);
  const next: Inbound = {
    ...identity,
    schema: 1,
    id,
    generation: binding.generation,
    conversationId: conversationId(message, binding.generation),
    status: "queued",
    createdAt: Math.max(Date.now(), (previous?.lastAcceptedAt ?? 0) + 1),
  };
  // Commit the inbox event and its order together so concurrent arrivals cannot
  // claim the same position or bypass the pending limit.
  const outcome = await storage.records.commit({
    operationId: storage.ids.create(),
    edits: [
      {
        recordId: clock.recordId,
        expectedRevision: clock.revision,
        replace: { schema: 1, lastAcceptedAt: next.createdAt },
      },
      { recordId: existing.record.recordId, expectedRevision: existing.record.revision, replace: next, asset },
    ],
  });
  if (outcome.state !== "refused" && outcome.state !== "needs-attention") return "persisted";
  return (await readInbound(storage, id)).value ? "persisted" : "retry";
};

export const readThread = async (storage: ExtensionStorageApi, id: string) => {
  const record = await storage.records.read(storage.records.id(`slack-thread/${id}`));
  return { record, value: schemaValue<ThreadConversation>(record) };
};

export const writeThread = (storage: ExtensionStorageApi, observed: StorageRecord, conversation: ThreadConversation) =>
  save(storage, observed, conversation);

export const threadRoot = async (
  storage: ExtensionStorageApi,
  event: Pick<SlackMessage, "appId" | "teamId" | "channelId" | "threadTs">,
) => {
  const id = sha([event.appId, event.teamId, event.channelId, event.threadTs]);
  const record = await storage.records.read(storage.records.id(`slack-thread-root/${id}`));
  return { record, value: schemaValue<{ schema: 1; generation: number; sessionId: string }>(record) };
};
