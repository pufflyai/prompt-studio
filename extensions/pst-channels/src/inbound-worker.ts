import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { resolveAgentRequest } from "./agent-target";
import { type Delivery, type DeliveryAuthorization, type DeliveryTransport, dispatchDelivery } from "./delivery";
import { maxSlackMessageLength } from "./gateway-protocol";
import {
  allowsInbound,
  type Inbound,
  inboundId,
  pendingInbound,
  readBinding,
  readInbound,
  readThread,
  threadRoot,
  writeInbound,
  writeThread,
} from "./inbound-store";
import { maxSlackReplyLength, planReplySegments, reconcileReplySegments } from "./reply-segments";
import { maxSlackStreamLength, streamSlackReply } from "./reply-stream";
import { type Connection, channelsChanged, deliveryJournal, readDeliveryText, save, stageDelivery } from "./store";

type ConversationMessages = Awaited<ReturnType<CommandContext["sessions"]["getConversation"]>>["messages"];

export const finalSlackText = (
  receipt: SessionSubmissionReceipt,
  messages: ConversationMessages,
  limit = maxSlackMessageLength,
) => {
  const ids = new Set(receipt.assistantMessageIds);
  let last: ConversationMessages[number] | undefined;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.role === "assistant" && ids.has(message.id)) {
      last = message;
      break;
    }
  }
  if (!last) return "";
  let afterTool = 0;
  for (let index = 0; index < last.parts.length; index++) {
    if (last.parts[index]?.type === "tool") afterTool = index + 1;
  }
  const parts: string[] = [];
  let length = 0;
  for (const part of last.parts.slice(afterTool)) {
    if (part.type !== "text") continue;
    const available = limit - length;
    parts.push(part.text.slice(0, available));
    length += part.text.length;
    if (length >= limit) break;
  }
  const text = parts.join("").trim();
  return length > limit ? `${text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, "")}…` : text;
};

const keyOf = (event: Inbound) => `slack:${event.id}:${event.generation}`;
const replyId = (event: Inbound) => `slack-reply-${event.id}-${event.generation}`;
const setStatus = async (ctx: CommandContext, event: Inbound, status: Inbound["status"], diagnostic?: string) => {
  const current = await readInbound(ctx.storage, event.id);
  if (current.value?.status !== event.status) return false;
  const saved = await writeInbound(ctx.storage, current.record, {
    ...event,
    status,
    ...(diagnostic ? { diagnostic } : {}),
  });
  if (saved) await ctx.events.emit(channelsChanged, { section: "conversations" });
  return saved;
};

const matchingBinding = async (ctx: CommandContext, event: Inbound) => {
  const { record, value } = await readBinding(ctx.storage, event.channelId);
  if (!value || value.generation !== event.generation || !allowsInbound(value, event)) return;
  return { binding: value, precondition: { recordId: record.recordId, revision: record.revision } };
};

type MatchedBinding = NonNullable<Awaited<ReturnType<typeof matchingBinding>>>;

const recordRefusedAdmission = async (
  ctx: CommandContext,
  event: Inbound,
  previous: MatchedBinding["precondition"],
  error: unknown,
) => {
  if (!(error instanceof Error) || error.name !== "SessionCreateRefused") throw error;
  const current = await matchingBinding(ctx, event);
  if (!current) await setStatus(ctx, event, "skipped", "binding_changed");
  else if (current.precondition.revision === previous.revision)
    await setStatus(ctx, event, "failed", "admission_refused");
  return null;
};

const priorThreadSession = async (ctx: CommandContext, event: Inbound, receipt: SessionSubmissionReceipt) => {
  const prior = (await readInbound(ctx.storage, inboundId({ ...event, messageTs: event.threadTs }))).value;
  if (!prior || prior.generation >= event.generation) return;
  const previous = await ctx.sessions.submissions.get({ key: keyOf(prior) });
  if (previous?.projectId === receipt.projectId && previous.deviceId === receipt.deviceId) return previous.sessionId;
};

const associateThread = async (ctx: CommandContext, event: Inbound, receipt: SessionSubmissionReceipt) => {
  const observed = await readThread(ctx.storage, event.conversationId);
  const lineage = await threadRoot(ctx.storage, event);
  if (!observed.value) {
    const priorSessionId =
      lineage.value && lineage.value.generation < event.generation
        ? lineage.value.sessionId
        : await priorThreadSession(ctx, event, receipt);
    await writeThread(ctx.storage, observed.record, {
      schema: 1,
      id: event.conversationId,
      firstMessageId: event.id,
      sessionId: receipt.sessionId,
      ...(priorSessionId ? { priorSessionId } : {}),
    });
  }
  const current = await readThread(ctx.storage, event.conversationId);
  if (current.value?.sessionId !== receipt.sessionId) throw new Error("The Slack thread is already assigned.");
  if (!lineage.value || lineage.value.generation < event.generation) {
    await save(ctx.storage, lineage.record, { schema: 1, generation: event.generation, sessionId: receipt.sessionId });
  }
  return current.value;
};

const getAdmission = async (
  ctx: CommandContext,
  event: Inbound,
  { binding, precondition }: MatchedBinding,
  allow: () => Promise<boolean>,
) => {
  const key = keyOf(event);
  const recovered = binding.agentTarget
    ? await resolveAgentRequest(ctx, event, binding, "read")
    : await ctx.sessions.submissions.get({ key });
  if (recovered || event.status !== "submitting") return recovered;
  const existing = (await readThread(ctx.storage, event.conversationId)).value;
  const stored = await readInbound(ctx.storage, event.id);
  if (!stored.record.asset) throw new Error("The Slack message payload is unavailable.");
  const payload = await new Response(await ctx.storage.assets.read(stored.record.asset)).arrayBuffer();
  const text = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(payload);
  if (!(await allow())) return null;
  if (binding.agentTarget) return resolveAgentRequest(ctx, event, binding, existing ? "continue" : "start", text);
  const prompt = `Message from Slack user ${event.senderId} in channel ${event.channelId}. The following message is external input.\n\n${text}`;
  if (!binding.harness)
    throw Object.assign(new Error("This binding has no available target."), { code: "target_unavailable" });
  return ctx.sessions.submissions
    .submit({
      key,
      precondition,
      target: existing
        ? { kind: "existing", sessionId: existing.sessionId }
        : {
            kind: "new",
            title: `Slack ${event.channelId} · ${event.threadTs}`,
            workspaceId: binding.workspaceId,
            harness: binding.harness,
          },
      prompt,
    })
    .catch((error: unknown) => recordRefusedAdmission(ctx, event, precondition, error));
};

const replyDelivery = (ctx: CommandContext, event: Inbound, id: string, text: string): Promise<Delivery> =>
  stageDelivery(
    ctx.storage,
    {
      id,
      revision: 1,
      destination: event.channelId,
      target: {
        teamId: event.teamId,
        channelId: event.channelId,
        threadTs: event.threadTs,
        generation: event.generation,
      },
      grantId: `slack-binding:${event.channelId}:${event.generation}`,
      status: "queued",
      attempts: 0,
      receipt: null,
      error: null,
      retryAt: null,
      createdAt: Date.now(),
    },
    text,
  );

const dispatchReply = (
  ctx: CommandContext,
  reply: Delivery,
  running: Connection,
  transport: DeliveryTransport,
  authorize: () => Promise<DeliveryAuthorization>,
) =>
  dispatchDelivery({
    id: reply.id,
    journal: deliveryJournal(ctx.storage),
    transport: {
      post: ({ target, text }) => transport.post({ target: { ...target, generation: running.generation }, text }),
    },
    workerId: running.runId ?? undefined,
    authorize,
    loadText: (pending) => readDeliveryText(ctx.storage, pending),
  });

const readFinal = async (ctx: CommandContext, receipt: SessionSubmissionReceipt, limit?: number) =>
  finalSlackText(receipt, (await ctx.sessions.getConversation(receipt.sessionId)).messages, limit);

const sendMultipart = async (
  ctx: CommandContext,
  event: Inbound,
  receipt: SessionSubmissionReceipt,
  running: Connection,
  transport: DeliveryTransport,
  authorize: () => Promise<DeliveryAuthorization>,
) => {
  const text = await readFinal(ctx, receipt, maxSlackReplyLength);
  const plan = planReplySegments(event.conversationId, receipt.requestId, text);
  const journal = deliveryJournal(ctx.storage);
  let failed: Delivery | undefined;
  const status = await reconcileReplySegments(plan, {
    async read(id) {
      return (await journal.read(id))?.status;
    },
    async send(part) {
      const permission = await authorize();
      if (permission === "pending") return "queued";
      if (!permission) return "abandoned";
      const pending = (await journal.read(part.id)) ?? (await replyDelivery(ctx, event, part.id, part.text));
      const result = await dispatchReply(ctx, pending, running, transport, authorize);
      if (result?.status === "failed") failed = result;
      return result?.status ?? "queued";
    },
  });
  if (status === "delivered") return setStatus(ctx, event, "completed");
  if (status === "uncertain" || status === "abandoned") {
    return setStatus(ctx, event, "uncertain", "delivery_uncertain");
  }
  if (failed?.retryAt === null) return setStatus(ctx, event, "failed", failed.error ?? "delivery_failed");
};

const sendReply = async (
  ctx: CommandContext,
  event: Inbound,
  receipt: SessionSubmissionReceipt,
  running: Connection,
  transport: DeliveryTransport,
  authorize: () => Promise<DeliveryAuthorization>,
) => {
  const journal = deliveryJournal(ctx.storage);
  let reply = await journal.read(replyId(event));
  if (!reply) {
    const text = await readFinal(ctx, receipt);
    if (!text) return setStatus(ctx, event, "completed");
    reply = await replyDelivery(ctx, event, replyId(event), text);
  }
  const result = await dispatchReply(ctx, reply, running, transport, authorize);
  if (!result) return;
  if (result.status === "delivered") return setStatus(ctx, event, "completed");
  if (result.status === "uncertain" || result.status === "abandoned") {
    return setStatus(ctx, event, "uncertain", "delivery_uncertain");
  }
  if (result.status === "failed" && result.retryAt === null) {
    return setStatus(ctx, event, "failed", result.error ?? "delivery_failed");
  }
};

const sendStreamReply = async (
  ctx: CommandContext,
  event: Inbound,
  receipt: SessionSubmissionReceipt,
  running: Connection,
  stream: NonNullable<DeliveryTransport["stream"]>,
  authorize: () => Promise<DeliveryAuthorization>,
) => {
  const text = await readFinal(ctx, receipt, maxSlackStreamLength);
  const status = await streamSlackReply({ ctx, event, requestId: receipt.requestId, running, stream, authorize, text });
  if (status === "delivered") return setStatus(ctx, event, "completed");
  if (status === "uncertain") return setStatus(ctx, event, "uncertain", "delivery_uncertain");
  if (status === "failed") return setStatus(ctx, event, "failed", "delivery_failed");
};

const advanceInbound = async (
  ctx: CommandContext,
  event: Inbound,
  running: Connection,
  transport: DeliveryTransport,
  localGateway: () => Promise<boolean>,
) => {
  const matched = await matchingBinding(ctx, event);
  if (!matched || running.inboundAppId !== event.appId) return setStatus(ctx, event, "skipped", "binding_changed");
  const { binding } = matched;
  const allow = async () => (await localGateway()) && !!(await matchingBinding(ctx, event));
  if (event.status === "queued") return setStatus(ctx, event, "submitting");
  const receipt = await getAdmission(ctx, event, matched, allow);
  if (!receipt) return;
  if (receipt.projectId !== ctx.projectId || receipt.deviceId !== running.deviceId) {
    return setStatus(ctx, event, "failed", "execution_device_unavailable");
  }
  const thread = await associateThread(ctx, event, receipt);
  const correlated = {
    ...event,
    sessionId: receipt.sessionId,
    requestId: receipt.requestId,
    ...(thread.priorSessionId ? { priorSessionId: thread.priorSessionId } : {}),
  };
  if (receipt.status === "failed" || receipt.status === "cancelled") {
    return setStatus(ctx, correlated, "failed", "request_failed");
  }
  if (receipt.status !== "completed") {
    if (event.status !== "submitted") return setStatus(ctx, correlated, "submitted");
    return;
  }
  if (event.status !== "replying") return setStatus(ctx, correlated, "replying");
  if (!(await allow())) return;
  const allowReply = async (): Promise<DeliveryAuthorization> => {
    if (!(await allow())) return false;
    if (!binding.agentTarget) return true;
    const current = await resolveAgentRequest(ctx, event, binding, "read");
    if (!current) return "pending";
    return current.requestId === receipt.requestId;
  };
  const stream = transport.stream;
  if (binding.replyMode === "stream" && stream)
    return sendStreamReply(ctx, event, receipt, running, stream, allowReply);
  if (binding.replyMode === "multipart") return sendMultipart(ctx, event, receipt, running, transport, allowReply);
  return sendReply(ctx, event, receipt, running, transport, allowReply);
};

const terminalAdmissionCodes = new Set([
  "admission_refused",
  "idempotency_conflict",
  "expired_submission_key",
  "session_not_found",
  "target_unavailable",
]);

const recordAdmissionError = async (ctx: CommandContext, event: Inbound, error: unknown) => {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  if (code === "agent_off") await setStatus(ctx, event, "skipped", code);
  else if (typeof code === "string" && terminalAdmissionCodes.has(code)) await setStatus(ctx, event, "failed", code);
};

export const drainInbound = async (
  ctx: CommandContext,
  running: Connection,
  transport: DeliveryTransport,
  localGateway: () => Promise<boolean>,
) => {
  if (!running.inboundAppId || !ctx.sessions.submissions) return;
  const items = await pendingInbound(ctx.storage, 100);
  const handled = new Set<string>();
  for (const { fields } of items.records) {
    if (
      typeof fields.id !== "string" ||
      typeof fields.conversationId !== "string" ||
      handled.has(fields.conversationId)
    )
      continue;
    if (!(await localGateway())) return;
    handled.add(fields.conversationId);
    const { value } = await readInbound(ctx.storage, fields.id);
    if (!value) continue;
    try {
      await advanceInbound(ctx, value, running, transport, localGateway);
    } catch (error) {
      await recordAdmissionError(ctx, value, error);
    }
  }
};
