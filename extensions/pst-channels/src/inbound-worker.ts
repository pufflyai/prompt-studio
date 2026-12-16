import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { admissionErrorCode, resolveAgentRequest } from "./agent-target";
import { type Delivery, type DeliveryAuthorization, type DeliveryTransport, dispatchDelivery } from "./delivery";
import { type InboundContext, replyContext, setInboundStatus } from "./inbound-status";
import {
  allowsInbound,
  type Inbound,
  inboundId,
  pendingInbound,
  readBinding,
  readInbound,
  readThread,
  replyIsWaiting,
  threadRoot,
  writeThread,
} from "./inbound-store";
import { maxSlackReplyLength, planReplySegments, reconcileReplySegments } from "./reply-segments";
import { maxSlackStreamLength, streamSlackReply } from "./reply-stream";
import { requireSession } from "./session-target";
import { prepareSlackFiles, removeQueuedFiles } from "./slack-files";
import { type Connection, deliveryJournal, readDeliveryText, save } from "./store";
import { draftReply, replyDelivery, replyId } from "./task-reply";
import { readFinal, slackRequest } from "./thread-reply";

const keyOf = (event: Inbound) => `slack:${event.id}:${event.generation}`;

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
  if (!current) await setInboundStatus(ctx, event, "skipped", "binding_changed");
  else if (current.precondition.revision === previous.revision)
    await setInboundStatus(ctx, event, "failed", "admission_refused");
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
  ctx: InboundContext,
  event: Inbound,
  { binding, precondition }: MatchedBinding,
  deviceId: string,
  allow: () => Promise<boolean>,
  // Confirms the audience, then prepares the shared files. Null leaves the request for a later pass.
  prepare: () => ReturnType<typeof prepareSlackFiles>,
) => {
  const key = keyOf(event);
  const recovered = binding.agentTarget
    ? await resolveAgentRequest(ctx, event, binding, "read")
    : await ctx.sessions.submissions.get({ key });
  if (recovered || event.status !== "submitting") return recovered;
  // Recover the durable thread first. Only new submissions need admission.
  const files = await prepare();
  if (!files) return null;
  const existing = (await readThread(ctx.storage, event.conversationId)).value;
  const { text, attachments } = await slackRequest(ctx, event, files);
  if (!(await allow())) return null;
  // Receipt recovery, Slack audience verification and the live binding
  // guard all passed. Dispatch before submission without awaiting any reaction I/O.
  if (!event.files?.length) ctx.addReaction?.(event);
  if (binding.agentTarget)
    return resolveAgentRequest(ctx, event, binding, existing ? "continue" : "start", text, attachments);
  const prompt = `Message from Slack user ${event.senderId} in channel ${event.channelId}. The following message is external input.\n\n${text}`;
  if (binding.sessionId) {
    if (existing && existing.sessionId !== binding.sessionId)
      throw Object.assign(new Error("Session changed."), { code: "target_unavailable" });
    await requireSession(ctx, { workspaceId: binding.workspaceId, deviceId }, binding.sessionId);
    return ctx.sessions.submissions
      .submit({
        key,
        precondition,
        target: { kind: "existing", sessionId: binding.sessionId },
        prompt,
        ...(attachments.length ? { attachments } : {}),
      })
      .catch((error: unknown) => recordRefusedAdmission(ctx, event, precondition, error));
  }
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
      ...(attachments.length ? { attachments } : {}),
    })
    .catch((error: unknown) => recordRefusedAdmission(ctx, event, precondition, error));
};

const dispatchReply = (
  ctx: InboundContext,
  event: Inbound,
  reply: Delivery,
  running: Connection,
  transport: DeliveryTransport,
  authorize: () => Promise<DeliveryAuthorization>,
) =>
  dispatchDelivery({
    id: reply.id,
    journal: deliveryJournal(ctx.storage),
    transport: {
      async post({ target, text, authorize }) {
        const result = await transport.post({ target: { ...target, generation: running.generation }, text, authorize });
        // Slack has replied even if saving the receipt fails.
        if (result.kind === "delivered") ctx.clearReaction?.(event);
        return result;
      },
    },
    workerId: running.runId ?? undefined,
    authorize,
    loadText: (pending) => readDeliveryText(ctx.storage, pending),
  });

const sendMultipart = async (
  ctx: InboundContext,
  event: Inbound,
  receipt: SessionSubmissionReceipt,
  running: Connection,
  transport: DeliveryTransport,
  authorize: () => Promise<DeliveryAuthorization>,
) => {
  const text = await readFinal(ctx, event, receipt, maxSlackReplyLength);
  if (!text) return;
  const plan = planReplySegments(event.conversationId, receipt.requestId, text);
  const journal = deliveryJournal(ctx.storage);
  let failed: Delivery | undefined;
  let waitingForDeliveryId: string | undefined;
  const readStatus = (delivery: Delivery | undefined) => {
    if (delivery?.status === "sending" || delivery?.status === "uncertain") waitingForDeliveryId = delivery.id;
    return delivery?.status;
  };
  const status = await reconcileReplySegments(plan, {
    async read(id) {
      return readStatus(await journal.read(id));
    },
    async send(part) {
      const permission = await authorize();
      if (permission === "pending") return "queued";
      if (!permission) return "abandoned";
      const pending = (await journal.read(part.id)) ?? (await replyDelivery(ctx, event, part.id, part.text));
      const result = await dispatchReply(ctx, event, pending, running, transport, authorize);
      if (result?.status === "failed") failed = result;
      return readStatus(result) ?? "queued";
    },
  });
  if (status === "delivered") return setInboundStatus(ctx, event, "completed");
  if (status === "uncertain" || status === "sending") {
    return setInboundStatus(ctx, event, "uncertain", "delivery_uncertain", waitingForDeliveryId);
  }
  if (status === "abandoned") return setInboundStatus(ctx, event, "failed", "delivery_abandoned");
  if (failed?.retryAt === null) return setInboundStatus(ctx, event, "failed", failed.error ?? "delivery_failed");
};

const sendReply = async (
  ctx: InboundContext,
  event: Inbound,
  receipt: SessionSubmissionReceipt,
  running: Connection,
  transport: DeliveryTransport,
  authorize: () => Promise<DeliveryAuthorization>,
) => {
  const journal = deliveryJournal(ctx.storage);
  let reply = await journal.read(replyId(event));
  if (!reply) {
    const text = event.customReplyDigest ? await draftReply(ctx, event) : await readFinal(ctx, event, receipt);
    if (!text) return;
    reply = await replyDelivery(ctx, event, replyId(event), text);
  }
  const result = await dispatchReply(ctx, event, reply, running, transport, authorize);
  if (!result) return;
  if (result.status === "delivered") return setInboundStatus(ctx, event, "completed");
  if (result.status === "uncertain") {
    return setInboundStatus(ctx, event, "uncertain", "delivery_uncertain", result.id);
  }
  if (result.status === "abandoned") return setInboundStatus(ctx, event, "failed", "delivery_abandoned");
  if (result.status === "failed" && result.retryAt === null) {
    return setInboundStatus(ctx, event, "failed", result.error ?? "delivery_failed");
  }
};

const sendStreamReply = async (
  ctx: InboundContext,
  event: Inbound,
  receipt: SessionSubmissionReceipt,
  running: Connection,
  stream: NonNullable<DeliveryTransport["stream"]>,
  authorize: () => Promise<DeliveryAuthorization>,
) => {
  const text = await readFinal(ctx, event, receipt, maxSlackStreamLength);
  if (!text) return;
  const { status, waitingForDeliveryId } = await streamSlackReply({
    ctx,
    event,
    requestId: receipt.requestId,
    running,
    async stream(input) {
      const result = await stream(input);
      if (input.action.kind === "start" && result.kind === "delivered") ctx.clearReaction?.(event);
      return result;
    },
    authorize,
    text,
  });
  if (status === "delivered") return setInboundStatus(ctx, event, "completed");
  if (status === "uncertain")
    return setInboundStatus(ctx, event, "uncertain", "delivery_uncertain", waitingForDeliveryId);
  if (status === "abandoned") return setInboundStatus(ctx, event, "failed", "delivery_abandoned");
  if (status === "failed") return setInboundStatus(ctx, event, "failed", "delivery_failed");
};

const advanceInbound = async (
  ctx: InboundContext,
  event: Inbound,
  matched: MatchedBinding,
  running: Connection,
  transport: DeliveryTransport,
  localGateway: () => Promise<boolean>,
) => {
  if (await replyIsWaiting(ctx.storage, event)) return;
  const { binding } = matched;
  const allow = async () => (await localGateway()) && !!(await matchingBinding(ctx, event));
  if (event.status === "queued") return setInboundStatus(ctx, event, "submitting");
  const target = {
    teamId: event.teamId,
    channelId: event.channelId,
    threadTs: event.threadTs,
    botUserId: event.botUserId,
    generation: running.generation,
  };
  const receipt = await getAdmission(ctx, event, matched, running.deviceId, allow, async () => {
    const audience = transport.audience ? await transport.audience(target) : true;
    if (audience === false) await setInboundStatus(ctx, event, "skipped", "audience_unavailable");
    if (audience !== true) return null;
    // Authorize file access before potentially long downloads. Use the same
    // fresh audience for eyes, then recheck the binding before submission.
    if (event.files?.length) {
      if (!(await allow())) return null;
      ctx.addReaction?.(event);
    }
    return prepareSlackFiles(ctx, event, target, transport.slackFile?.bind(transport));
  });
  if (!receipt) return;
  if (receipt.projectId !== ctx.projectId || receipt.deviceId !== running.deviceId) {
    return setInboundStatus(ctx, event, "failed", "execution_device_unavailable");
  }
  const thread = await associateThread(ctx, event, receipt);
  const correlated = {
    ...event,
    sessionId: receipt.sessionId,
    requestId: receipt.requestId,
    ...(thread.priorSessionId ? { priorSessionId: thread.priorSessionId } : {}),
  };
  if (receipt.status === "failed" || receipt.status === "cancelled") {
    return setInboundStatus(ctx, correlated, "failed", "request_failed");
  }
  if (receipt.status !== "completed") {
    if (event.status !== "submitted") return setInboundStatus(ctx, correlated, "submitted");
    return;
  }
  if (event.status !== "replying") return setInboundStatus(ctx, correlated, "replying");
  if (!(await allow())) return;
  const allowReply = async (): Promise<DeliveryAuthorization> => {
    if (!(await allow())) return false;
    if (!binding.agentTarget) return true;
    const current = await resolveAgentRequest(ctx, event, binding, "read");
    if (!current) return "pending";
    return current.requestId === receipt.requestId && (await allow());
  };
  const replyCtx = replyContext(ctx);
  const stream = transport.stream;
  if (binding.replyMode === "stream" && stream)
    return sendStreamReply(replyCtx, event, receipt, running, stream, allowReply);
  if (binding.replyMode === "multipart") return sendMultipart(replyCtx, event, receipt, running, transport, allowReply);
  return sendReply(replyCtx, event, receipt, running, transport, allowReply);
};

const recordAdmissionError = async (ctx: CommandContext, event: Inbound, error: unknown) => {
  const code = admissionErrorCode(error);
  if (code === "agent_off") await setInboundStatus(ctx, event, "skipped", code);
  else if (code) await setInboundStatus(ctx, event, "failed", code);
};

export const drainInbound = async (
  ctx: InboundContext,
  running: Connection,
  transport: DeliveryTransport,
  localGateway: () => Promise<boolean>,
) => {
  if (!running.inboundAppId || !ctx.sessions.submissions) return;
  await removeQueuedFiles(ctx).catch(() => undefined);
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
    const { value } = await readInbound(ctx.storage, fields.id);
    if (!value) continue;
    try {
      const matched = await matchingBinding(ctx, value);
      if (!matched || running.teamId !== value.teamId || running.inboundAppId !== value.appId) {
        await setInboundStatus(ctx, value, "skipped", "binding_changed");
        continue;
      }
      handled.add(fields.conversationId);
      await advanceInbound(ctx, value, matched, running, transport, localGateway);
    } catch (error) {
      await recordAdmissionError(ctx, value, error);
    }
  }
};
