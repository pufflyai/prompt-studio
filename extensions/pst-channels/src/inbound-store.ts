import type { ExtensionStorageApi, StoragePredicate, StorageRecord } from "@pstdio/sdk/extensions";
import { outboundRoot } from "./alert-thread";
import type { IngressDisposition, SlackMessage } from "./slack-ingress";
import { queueChanged, save, schemaValue, stageDeliveryPayload } from "./store";
import type { ThreadConversation } from "./thread-conversation";

export type Binding = {
  schema: 1;
  generation: number;
  enabled: boolean;
  teamId: string;
  appId: string;
  channelId: string;
  senderIds: string[];
  postTargets?: string[];
  allowEveryone?: boolean;
  channelName?: string;
  workspaceId: string;
  replyMode?: "multipart" | "stream";
  sessionId?: string;
  mentionsOnly?: boolean;
  harness?: { harnessId: string; instructions?: string; model?: string; params?: Record<string, string | boolean> };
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
  skipped?:
    | "missing_scope"
    | "unsupported"
    | "too_large"
    | "limit"
    | "unavailable"
    | "rate_limited"
    | "retrieval_failed"
    | "failed";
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
  alertDeliveryId?: string;
  sentRootId?: string;
  customReplyDigest?: string;
  replyFiles?: true;
  waitingForDeliveryId?: string;
  sessionId?: string;
  requestId?: string;
  /** The earlier message whose running request this message joined. That message posts the answer. */
  joinedId?: string;
  /** The shared plan was already visible when this message joined the request. */
  joinedAfterPlan?: true;
  supervisor?: boolean;
  /** A joined mention still needs a diagnostic if the owner chose silence. */
  quiet?: true;
  connectionGeneration?: number;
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
export const maxPending = 100;
export { inboxIndexes } from "./inbox-indexes";

const sha = (parts: string[]) => Bun.CryptoHasher.hash("sha256", JSON.stringify(parts), "hex");
const deferredRootAge = 10 * 60 * 1000;
const allowedSlackClockSkew = 60 * 1000;
export const inboundId = (message: Pick<SlackMessage, "appId" | "teamId" | "channelId" | "messageTs">) =>
  sha([message.appId, message.teamId, message.channelId, message.messageTs]);

const conversationId = (message: SlackMessage, generation: number) =>
  sha([message.appId, message.teamId, message.channelId, message.threadTs, String(generation)]);

export const readBinding = async (storage: ExtensionStorageApi, channelId: string) => {
  const key = channelId.startsWith("@") ? sha([channelId]) : channelId;
  const record = await storage.records.read(storage.records.id(`binding/${key}`));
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

export const pendingInbound = (
  storage: ExtensionStorageApi,
  limit: number,
  conversation?: string,
  cursor?: string,
  teamId?: string,
) =>
  storage.records.query({
    index: "slack-inbox",
    where: {
      all: [
        readyForWorker,
        ...(teamId ? [{ field: "teamId", op: "eq" as const, value: teamId }] : []),
        ...(conversation ? [{ field: "conversationId", op: "eq" as const, value: conversation }] : []),
      ],
    },
    fields: ["id", "conversationId"],
    limit,
    cursor,
  });

export const inboundUnfinished = (status: InboundStatus) => (tasksInProgress as InboundStatus[]).includes(status);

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

const threadDisposition = async (storage: ExtensionStorageApi, message: SlackMessage, generation: number) => {
  if (message.teamId.startsWith("@")) {
    if (message.kind === "app_mention") return "accept";
    const thread = await readThread(storage, conversationId(message, generation));
    if (thread.value) return "accept";
    const pending = await pendingInbound(storage, 1, conversationId(message, generation));
    return pending.records.length ? "accept" : "ignored";
  }
  if (message.messageTs === message.threadTs) {
    return message.channelId.startsWith("D") || message.kind === "app_mention" ? "accept" : "ignored";
  }
  const rootId = inboundId({ ...message, messageTs: message.threadTs });
  const root = await readInbound(storage, rootId);
  if (root.value && !root.value.tooLong) return "accept";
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
  (!message.teamId.startsWith("@") && message.text.includes(`<@${message.botUserId}>`));

function sourceDisposition(binding: Binding, message: SlackMessage) {
  if (!acceptsResponseMode(binding, message)) return "ignored";
  // While the previous generation retires, ask Slack to retry eligible mentions.
  if (binding.pendingRetirement?.enableAfterRetirement && allowsInbound({ ...binding, enabled: true }, message))
    return "retry";
  return allowsInbound(binding, message) ? "accept" : "ignored";
}

const inboundAsset = (storage: ExtensionStorageApi, message: SlackMessage) =>
  message.tooLong ? null : stageDeliveryPayload(storage, message.text);

// Preserve the Slack message key for legacy sessions. A provider event ID
// additionally fences replay across conversations and source replacements.
const eventReceipt = async (storage: ExtensionStorageApi, message: SlackMessage, generation?: number) => {
  if (generation === undefined) return { edits: [] };
  const key = sha([message.teamId, message.appId, message.eventId]);
  const receipt = await storage.records.read(storage.records.id(`received/${key}`));
  // Profile changes and failed lookups do not change the Slack event being replayed.
  const { senderName: _senderName, ...payload } = message;
  const digest = sha([JSON.stringify(payload)]);
  const prior = schemaValue<{ schema: 1; digest: string }>(receipt);
  if (prior) return { decision: prior.digest === digest ? ("persisted" as const) : ("ignored" as const) };
  return {
    edits: [{ recordId: receipt.recordId, expectedRevision: receipt.revision, replace: { schema: 1, digest } }],
  };
};

const initialStatus = (message: SlackMessage) =>
  message.tooLong ? ({ status: "failed", diagnostic: "message_too_long" } as const) : ({ status: "queued" } as const);

// Reserve the last slot for session bindings even when Supervisor cannot drain.
const admissionLimit = (supervisor: boolean) => (supervisor ? maxPending - 1 : maxPending);
const supervisorEyes = (binding: Binding) => !!binding.agentTarget && !binding.teamId.startsWith("@");

export const acceptInbound = async (
  storage: ExtensionStorageApi,
  message: SlackMessage,
  connectionGeneration?: number,
): Promise<IngressDisposition> => {
  const id = inboundId(message);
  const replay = await eventReceipt(storage, message, connectionGeneration);
  if (replay.decision) return replay.decision;
  const existing = await readInbound(storage, id);
  if (existing.value) return "persisted";
  const { value: binding, record } = await readBinding(storage, message.channelId);
  if (!binding) return "ignored";
  const decision = sourceDisposition(binding, message);
  if (decision !== "accept") return decision;
  const root = await outboundRoot(storage, binding, record.revision, message);
  const disposition = root ? "accept" : await threadDisposition(storage, message, binding.generation);
  if (disposition === "retry" || disposition === "ignored") return disposition;
  const newMention = disposition === "accept" || message.tooLong ? undefined : disposition;
  const rootId = message.messageTs === message.threadTs ? id : newMention?.rootId;
  const clock = await storage.records.read(storage.records.id("slack-inbox-clock"));
  const previous = schemaValue<{ schema: 1; lastAcceptedAt: number }>(clock);
  const supervisor = supervisorEyes(binding);
  const limit = admissionLimit(supervisor);
  const pending = await storage.records.query({
    index: "slack-inbox",
    where: { all: [unfinished, { field: "teamId", op: "eq", value: message.teamId }] },
    fields: ["id"],
    limit,
  });
  if (pending.records.length >= limit) {
    if (rootId) await rememberDeferredRoot(storage, rootId);
    return "retry";
  }
  const { text: _text, ...identity } = message;
  const asset = await inboundAsset(storage, message);
  const next: Inbound = {
    ...identity,
    ...root,
    schema: 1,
    id,
    generation: binding.generation,
    supervisor,
    ...(connectionGeneration !== undefined ? { connectionGeneration } : {}),
    conversationId: conversationId(message, binding.generation),
    ...initialStatus(message),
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
      ...(!newMention
        ? []
        : [
            {
              recordId: newMention.anchor.recordId,
              expectedRevision: newMention.anchor.revision,
              replace: { schema: 1, messageTs: message.messageTs },
            },
          ]),
      ...replay.edits,
      { recordId: existing.record.recordId, expectedRevision: existing.record.revision, replace: next, asset },
    ],
  });
  if (outcome.state !== "refused" && outcome.state !== "needs-attention") {
    queueChanged();
    return "persisted";
  }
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
