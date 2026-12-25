import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { readAnswerDecision, saveAnswerDecision } from "./answer-decision";
import { channelSlot } from "./channel-records";
import type { ReplyFile } from "./contracts";
import {
  type Delivery,
  type DeliveryAuthorization,
  type DeliveryTransport,
  dispatchDelivery,
  recoverDelivery,
  sendingInterrupted,
} from "./delivery";
import { maxSlackMessageLength } from "./gateway-protocol";
import { type InboundContext, replyJournal, setInboundStatus } from "./inbound-status";
import type { Binding, Inbound } from "./inbound-store";
import { maxSlackReplyLength, reconcileReplySegments, resumeReplySegments, shorten } from "./reply-segments";
import { maxSlackStreamLength, streamSlackReply } from "./reply-stream";
import { type Connection, deliveryJournal, readDelivery, readOutgoingText, type StoredDelivery } from "./store";
import { draftReply, replyDelivery, replyId } from "./task-reply";
import { readFinal } from "./thread-reply";

const digestOf = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

/** The final answer's first Slack write in any reply format. Multipart and stream replies share its id. */
export const firstReplyDelivery = async (ctx: CommandContext, event: Inbound, requestId: string) => {
  const journal = deliveryJournal(ctx.storage);
  return (await journal.read(replyId(event))) ?? (await journal.read(digestOf([event.conversationId, requestId, 0])));
};

// The multipart segments of an answer, in the split its staged segments used.
const replySegments = (ctx: CommandContext, event: Inbound, requestId: string, text: string) =>
  resumeReplySegments(event.conversationId, requestId, text, async (id) => {
    const { value } = await readDelivery(ctx.storage, id);
    return (value as StoredDelivery | undefined)?.payloadDigest;
  });

/** Whether every Slack write of the final answer was delivered, in any reply format. */
export const finalReplyComplete = async (ctx: CommandContext, event: Inbound, requestId: string, answer?: string) => {
  const journal = deliveryJournal(ctx.storage);
  const delivered = async (id: string) => (await journal.read(id))?.status === "delivered";
  if (await delivered(replyId(event))) return true;
  // Stream and multipart replies share segment ids. A stream is whole only once Slack accepted its stop.
  const first = digestOf([event.conversationId, requestId, 0]);
  const stored = (await readDelivery(ctx.storage, first)).value as { streamAction?: string } | undefined;
  const legacy = await channelSlot(ctx.storage, `reply-stream/${first}`);
  if (stored?.streamAction || legacy.row) return delivered(digestOf([event.conversationId, requestId, "stop"]));
  if (answer === undefined && event.replyFiles) answer = (await draftReply(ctx, event)).message;
  if (answer === undefined) return false;
  const plan = await replySegments(ctx, event, requestId, shorten(answer, maxSlackReplyLength));
  if (!plan) return false;
  for (const part of plan.parts) if (!(await delivered(part.id))) return false;
  return true;
};

/**
 * Where the final answer stands, even if the transcript can no longer show it: "none" before it is
 * journaled, "waiting" while a retry may still send it, "unsent" once it can no longer reach Slack,
 * and "shown" once Slack may show it.
 */
export const replyState = (first: Delivery | undefined) => {
  if (!first) return "none";
  if (first.status === "queued" || (first.status === "failed" && first.retryAt !== null)) return "waiting";
  if (first.status === "failed" || (first.status === "abandoned" && first.error === "superseded")) return "unsent";
  return "shown";
};

export const dispatchReply = (
  ctx: InboundContext,
  event: Inbound,
  reply: Delivery,
  running: Connection,
  transport: DeliveryTransport,
  authorize: () => Promise<DeliveryAuthorization>,
  files?: ReplyFile[],
) =>
  dispatchDelivery({
    id: reply.id,
    // Slack showing a reply clears the message's eyes reaction.
    journal: replyJournal(ctx, event),
    transport: {
      post: ({ target, ...request }) =>
        transport.post({
          target: { ...target, generation: running.generation },
          ...(files ? { files } : {}),
          ...request,
        }),
    },
    workerId: running.runId ?? undefined,
    authorize,
    loadText: (pending) => readOutgoingText(ctx.storage, pending),
  });

export type FinalReply = {
  ctx: InboundContext;
  event: Inbound;
  receipt: SessionSubmissionReceipt;
  running: Connection;
  transport: DeliveryTransport;
  authorize: () => Promise<DeliveryAuthorization>;
  replyMode: Binding["replyMode"];
  // The answer decided below an early plan, without the plan. Retries reuse it.
  answer?: string;
  files?: ReplyFile[];
};

const readAnswer = ({ ctx, event, receipt, answer }: FinalReply, limit = maxSlackMessageLength) =>
  answer === undefined ? readFinal(ctx, event, receipt, { limit }) : shorten(answer, limit);

// Multipart and stream replies take several Slack writes. The answer is decided before the first
// one, so a retry finishes the reply even when the transcript no longer shows it.
const decideAnswer = async (reply: FinalReply, limit: number) => {
  if (reply.answer !== undefined) return shorten(reply.answer, limit);
  const { ctx, event, receipt } = reply;
  const { record, decided } = await readAnswerDecision(ctx.storage, event, receipt.requestId);
  if (decided?.answer) return shorten(decided.answer, limit);
  if (decided) {
    await setInboundStatus(ctx, event, "failed", decided.diagnostic ?? "missing_reply");
    return;
  }
  // Long enough for every reply format, so a changed format still sends the same answer.
  const answer = await readFinal(ctx, event, receipt, { limit: Math.max(maxSlackReplyLength, maxSlackStreamLength) });
  if (!answer || !(await saveAnswerDecision(ctx.storage, record, answer))) return;
  return shorten(answer, limit);
};

const sendMultipart = async (reply: FinalReply) => {
  const { ctx, event, receipt, running, transport, authorize } = reply;
  const text = await decideAnswer(reply, maxSlackReplyLength);
  if (!text) return;
  const plan = await replySegments(ctx, event, receipt.requestId, text);
  // Staged segments that match no split cannot resume without losing or repeating text.
  if (!plan) return setInboundStatus(ctx, event, "uncertain", "delivery_uncertain");
  const journal = deliveryJournal(ctx.storage);
  let failed: Delivery | undefined;
  let waitingForDeliveryId: string | undefined;
  const readStatus = (delivery: Delivery | undefined) => {
    if (delivery?.status === "sending" || delivery?.status === "uncertain") waitingForDeliveryId = delivery.id;
    return delivery?.status;
  };
  const status = await reconcileReplySegments(plan.parts, {
    async read(id) {
      const delivery = await journal.read(id);
      // A segment whose attempt ended without saving its outcome becomes uncertain, without posting again.
      if (delivery && sendingInterrupted(delivery, running.runId ?? undefined)) {
        return readStatus((await recoverDelivery(journal, id, delivery)) ?? delivery);
      }
      return readStatus(delivery);
    },
    async send(part) {
      const permission = await authorize();
      if (permission === "pending") return "queued";
      if (!permission) return "abandoned";
      const files = part.id === plan.parts[0]?.id ? reply.files : undefined;
      const pending =
        (await journal.read(part.id)) ??
        (await replyDelivery(ctx, event, part.id, part.text, plan.linksRewritten, !!files));
      const result = await dispatchReply(ctx, event, pending, running, transport, authorize, files);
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

const sendReply = async (final: FinalReply) => {
  const { ctx, event, running, transport, authorize } = final;
  const journal = deliveryJournal(ctx.storage);
  let reply = await journal.read(replyId(event));
  if (!reply) {
    // A reply drafted with the reply command replaces the transcript's final text.
    const text = await readAnswer(final);
    if (!text) return;
    reply = await replyDelivery(ctx, event, replyId(event), text, false, !!final.files);
  }
  const result = await dispatchReply(ctx, event, reply, running, transport, authorize, final.files);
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

const sendStreamReply = async (reply: FinalReply, stream: NonNullable<DeliveryTransport["stream"]>) => {
  const { ctx, event, receipt, running, authorize } = reply;
  const text = await decideAnswer(reply, maxSlackStreamLength);
  if (!text) return;
  const { status, waitingForDeliveryId } = await streamSlackReply({
    ctx,
    event,
    requestId: receipt.requestId,
    running,
    stream,
    authorize,
    text,
  });
  if (status === "delivered") return setInboundStatus(ctx, event, "completed");
  if (status === "uncertain")
    return setInboundStatus(ctx, event, "uncertain", "delivery_uncertain", waitingForDeliveryId);
  if (status === "abandoned") return setInboundStatus(ctx, event, "failed", "delivery_abandoned");
  if (status === "failed") return setInboundStatus(ctx, event, "failed", "delivery_failed");
};

/** Delivers the completed request's final text in the binding's reply format. */
export const sendFinal = async (reply: FinalReply) => {
  if (reply.event.customReplyDigest) {
    const draft = await draftReply(reply.ctx, reply.event);
    reply = { ...reply, answer: draft.message ?? reply.answer, files: draft.files };
    // Slack streams cannot carry uploads. Split a long file answer using the normal segment journal.
    if (draft.files && reply.replyMode) return sendMultipart(reply);
  }
  const stream = reply.transport.stream;
  if (reply.replyMode === "stream" && stream) return sendStreamReply(reply, stream);
  if (reply.replyMode === "multipart") return sendMultipart(reply);
  return sendReply(reply);
};
