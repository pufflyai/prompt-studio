import type { ExtensionStorageApi, StorageRecord, StorageRecordIndex } from "@pstdio/sdk/extensions";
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
    orderBy: [{ field: "messageTs", direction: "asc" }],
    fields: {
      id: { path: ["id"], type: "string" },
      eventId: { path: ["eventId"], type: "string" },
      channelId: { path: ["channelId"], type: "string" },
      threadTs: { path: ["threadTs"], type: "string" },
      messageTs: { path: ["messageTs"], type: "string" },
      conversationId: { path: ["conversationId"], type: "string" },
      status: { path: ["status"], type: "string" },
      diagnostic: { path: ["diagnostic"], type: "string" },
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

export const pendingInbound = (storage: ExtensionStorageApi, limit: number, conversation?: string, cursor?: string) =>
  storage.records.query({
    index: "slack-inbox",
    where: conversation
      ? {
          all: [
            { field: "status", op: "in", value: tasksInProgress },
            { field: "conversationId", op: "eq", value: conversation },
          ],
        }
      : { field: "status", op: "in", value: tasksInProgress },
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

const threadIsAllowed = async (storage: ExtensionStorageApi, message: SlackMessage) => {
  if (message.messageTs === message.threadTs)
    return message.channelId.startsWith("D") || message.kind === "app_mention";
  const root = await readInbound(storage, inboundId({ ...message, messageTs: message.threadTs }));
  return !!root.value;
};

export const acceptInbound = async (
  storage: ExtensionStorageApi,
  message: SlackMessage,
): Promise<IngressDisposition> => {
  const id = inboundId(message);
  const existing = await readInbound(storage, id);
  if (existing.value) return "persisted";
  const { value: binding } = await readBinding(storage, message.channelId);
  if (!binding || !allowsInbound(binding, message) || !(await threadIsAllowed(storage, message))) return "ignored";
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
    createdAt: Date.now(),
  };
  if (await save(storage, existing.record, next, asset)) return "persisted";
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
