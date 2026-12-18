import type { ExtensionStorageApi, StoragePredicate, StorageRecord, StorageRecordIndex } from "@pstdio/sdk/extensions";
import { alertOccurrence } from "./alert-thread";
import type { IngressDisposition, SlackMessage } from "./slack-ingress";
import { save, schemaValue, stageDeliveryPayload } from "./store";
import type { ThreadConversation } from "./thread-conversation";

export type Binding = {
  schema: 1;
  generation: number;
  enabled: boolean;
  teamId: string;
  appId: string;
  channelId: string;
  senderIds: string[];
  allowEveryone?: boolean;
  channelName?: string;
  workspaceId: string;
  replyMode?: "multipart" | "stream";
  sessionId?: string;
  mentionsOnly?: boolean;
  harness?: { harnessId: string; model?: string; params?: Record<string, string | boolean> };
  agentTarget?: { agentId: string; revision: string };
  pendingRetirement?: {
    previous: Pick<Binding, "agentTarget" | "enabled" | "appId" | "channelId" | "teamId" | "generation">;
    enableAfterRetirement: boolean;
  };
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
/** The outcome for one Slack file: a session attachment ID, or why it was left out. */
export type InboundFile = {
  slackFileId: string;
  name: string;
  fileId?: string;
  sizeBytes?: number;
  skipped?: "unsupported" | "too_large" | "limit" | "unavailable" | "rate_limited" | "failed";
};
export type Inbound = Omit<SlackMessage, "text" | "botUserId"> & {
  botUserId?: string;
  schema: 1;
  id: string;
  generation: number;
  conversationId: string;
  status: InboundStatus;
  createdAt: number;
  diagnostic?: string;
  alertOccurrenceId?: string;
  customReplyDigest?: string;
  waitingForDeliveryId?: string;
  sessionId?: string;
  requestId?: string;
  /** The earlier message whose running request this message joined. That message posts the answer. */
  joinedId?: string;
  priorSessionId?: string;
  attachments?: InboundFile[];
  /** Slack asked to slow down while this file was read. */
  fileRetry?: { slackFileId: string; attempts: number; retryAt: number };
};
const tasksInProgress = ["queued", "submitting", "submitted", "replying"] satisfies InboundStatus[];
const unfinished: StoragePredicate = {
  any: [
    { field: "status", op: "in", value: tasksInProgress },
    {
      all: [
        { field: "status", op: "eq", value: "uncertain" },
        {
          exists: {
            index: "slack-bindings",
            on: [
              { sourceField: "channelId", relatedField: "channelId" },
              { sourceField: "generation", relatedField: "generation" },
            ],
            where: { field: "enabled", op: "eq", value: true },
          },
        },
      ],
    },
  ],
};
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
      sessionId: { path: ["sessionId"], type: "string" },
      mentionsOnly: { path: ["mentionsOnly"], type: "boolean" },
      harnessId: { path: ["harness", "harnessId"], type: "string" },
      model: { path: ["harness", "model"], type: "string" },
      agentId: { path: ["agentTarget", "agentId"], type: "string" },
      pendingActivation: { path: ["pendingRetirement", "enableAfterRetirement"], type: "boolean" },
      retiringGeneration: { path: ["pendingRetirement", "previous", "generation"], type: "number" },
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
      generation: { path: ["generation"], type: "number" },
      threadTs: { path: ["threadTs"], type: "string" },
      messageTs: { path: ["messageTs"], type: "string" },
      createdAt: { path: ["createdAt"], type: "number" },
      conversationId: { path: ["conversationId"], type: "string" },
      status: { path: ["status"], type: "string" },
      diagnostic: { path: ["diagnostic"], type: "string" },
      waitingForDeliveryId: { path: ["waitingForDeliveryId"], type: "string" },
      sessionId: { path: ["sessionId"], type: "string" },
      requestId: { path: ["requestId"], type: "string" },
      priorSessionId: { path: ["priorSessionId"], type: "string" },
    },
  },
];

const sha = (parts: string[]) => Bun.CryptoHasher.hash("sha256", JSON.stringify(parts), "hex");
const deferredRootAge = 10 * 60 * 1000;
const allowedSlackClockSkew = 60 * 1000;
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

export const inboundUnfinished = (status: InboundStatus) => (tasksInProgress as InboundStatus[]).includes(status);

/**
 * The earlier unfinished message in the thread that started the request this message joined. A
 * message sent while the agent works is delivered into its running request instead of a new one.
 * The owner is found once, at admission, and then kept on the message while the request matches.
 */
export const requestOwner = async (storage: ExtensionStorageApi, event: Inbound, requestId: string) => {
  if (event.joinedId) {
    // The agent can refuse live input after admission. The host then queues it as its own request,
    // and this message must post that request's answer.
    const { value: owner } = await readInbound(storage, event.joinedId);
    return owner?.requestId === requestId ? event.joinedId : undefined;
  }
  if (event.status !== "submitting") return;
  const pending = await pendingInbound(storage, maxPending, event.conversationId);
  for (const { fields } of pending.records) {
    if (fields.id === event.id || typeof fields.id !== "string") return;
    const { value } = await readInbound(storage, fields.id);
    if (value?.requestId === requestId) return value.id;
  }
};

export const replyIsWaiting = async (storage: ExtensionStorageApi, event: Inbound) => {
  const earlier = await storage.records.query({
    index: "slack-inbox",
    where: {
      all: [
        { field: "conversationId", op: "eq", value: event.conversationId },
        { field: "status", op: "eq", value: "uncertain" },
        { field: "createdAt", op: "lt", value: event.createdAt },
      ],
    },
    fields: ["id"],
    limit: 1,
  });
  return earlier.records.length > 0;
};

export const allowsInbound = (
  binding: Binding | undefined,
  message: Pick<SlackMessage, "appId" | "teamId" | "channelId" | "senderId">,
) =>
  !!binding?.enabled &&
  binding.appId === message.appId &&
  binding.teamId === message.teamId &&
  binding.channelId === message.channelId &&
  (binding.allowEveryone === true || binding.senderIds.includes(message.senderId));

const deferredRoots = async (storage: ExtensionStorageApi) => {
  const record = await storage.records.read(storage.records.id("slack-deferred-roots"));
  const value = schemaValue<{ schema: 1; roots: { id: string; expiresAt: number }[] }>(record);
  return { record, roots: (value?.roots ?? []).filter(({ expiresAt }) => expiresAt > Date.now()) };
};

const rememberDeferredRoot = async (storage: ExtensionStorageApi, id: string) => {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { record, roots } = await deferredRoots(storage);
    if (roots.some((root) => root.id === id)) return;
    const next = { id, expiresAt: Date.now() + deferredRootAge };
    if (await save(storage, record, { schema: 1, roots: [...roots.slice(1 - maxPending), next] })) return;
  }
};

// Slack timestamps are decimal strings with exactly six fractional digits.
const atOrAfter = (a: string, b: string) => (a.length === b.length ? a >= b : a.length > b.length);

const threadDisposition = async (storage: ExtensionStorageApi, message: SlackMessage) => {
  if (message.messageTs === message.threadTs) {
    return message.channelId.startsWith("D") || message.kind === "app_mention" ? "accept" : "ignored";
  }
  const rootId = inboundId({ ...message, messageTs: message.threadTs });
  const root = await readInbound(storage, rootId);
  if (root.value) return "accept";
  // A mention can arrive halfway through a conversation. Record only its
  // timestamp so subsequent replies can queue even before a session exists.
  const anchor = await storage.records.read(storage.records.id(`slack-mention/${rootId}`));
  const first = schemaValue<{ schema: 1; messageTs: string }>(anchor);
  if (first && atOrAfter(message.messageTs, first.messageTs)) return "accept";
  if (message.kind === "app_mention") return { anchor, rootId };
  const { roots } = await deferredRoots(storage);
  // An earlier mention or root can still arrive after a later mention.
  // Retry recent replies even if the thread is years old.
  const now = Date.now();
  const recent = (ts: string, windowMs: number) => {
    const age = now - Number(ts) * 1000;
    return age >= -allowedSlackClockSkew && age < windowMs;
  };
  return roots.some(({ id }) => id === rootId) ||
    recent(message.threadTs, deferredRootAge) ||
    recent(message.messageTs, 15_000)
    ? "retry"
    : "ignored";
};

const acceptsResponseMode = (binding: Binding, message: SlackMessage) =>
  !binding.mentionsOnly ||
  message.kind === "app_mention" ||
  message.channelId.startsWith("D") ||
  message.text.includes(`<@${message.botUserId}>`);

function sourceDisposition(binding: Binding, message: SlackMessage) {
  if (!acceptsResponseMode(binding, message)) return "ignored";
  // While the previous generation retires, ask Slack to retry eligible mentions.
  if (binding.pendingRetirement?.enableAfterRetirement && allowsInbound({ ...binding, enabled: true }, message))
    return "retry";
  return allowsInbound(binding, message) ? "accept" : "ignored";
}

export const acceptInbound = async (
  storage: ExtensionStorageApi,
  message: SlackMessage,
): Promise<IngressDisposition> => {
  const id = inboundId(message);
  const existing = await readInbound(storage, id);
  if (existing.value) return "persisted";
  const { value: binding } = await readBinding(storage, message.channelId);
  if (!binding) return "ignored";
  const decision = sourceDisposition(binding, message);
  if (decision !== "accept") return decision;
  const alertOccurrenceId = await alertOccurrence(storage, binding, message);
  const disposition = alertOccurrenceId ? "accept" : await threadDisposition(storage, message);
  if (disposition === "retry" || disposition === "ignored") return disposition;
  const anchor = disposition === "accept" ? undefined : disposition;
  const rootId = message.messageTs === message.threadTs ? id : anchor?.rootId;
  const clock = await storage.records.read(storage.records.id("slack-inbox-clock"));
  const previous = schemaValue<{ schema: 1; lastAcceptedAt: number }>(clock);
  const pending = await storage.records.query({
    index: "slack-inbox",
    where: unfinished,
    fields: ["id"],
    limit: maxPending,
  });
  if (pending.records.length >= maxPending) {
    if (rootId) await rememberDeferredRoot(storage, rootId);
    return "retry";
  }
  const { text, ...identity } = message;
  const asset = await stageDeliveryPayload(storage, text);
  const next: Inbound = {
    ...identity,
    ...(alertOccurrenceId ? { alertOccurrenceId } : {}),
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
      ...(disposition === "accept"
        ? []
        : [
            {
              recordId: disposition.anchor.recordId,
              expectedRevision: disposition.anchor.revision,
              replace: { schema: 1, messageTs: message.messageTs },
            },
          ]),
      { recordId: existing.record.recordId, expectedRevision: existing.record.revision, replace: next, asset },
    ],
  });
  if (outcome.state !== "refused" && outcome.state !== "needs-attention") return "persisted";
  if ((await readInbound(storage, id)).value) return "persisted";
  if (rootId) await rememberDeferredRoot(storage, rootId);
  return "retry";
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
