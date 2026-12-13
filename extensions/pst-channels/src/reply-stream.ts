import type { CommandContext } from "@pstdio/sdk/extensions";
import {
  type Delivery,
  type DeliveryAuthorization,
  type DeliveryJournal,
  type DeliveryTransport,
  dispatchDelivery,
  recoverDelivery,
  type SlackStreamAction,
} from "./delivery";
import type { Inbound } from "./inbound-store";
import { planReplySegments } from "./reply-segments";
import { type Connection, save, schemaValue } from "./store";

export const maxSlackStreamLength = 12_000;
type Operation = { schema: 1; digest: string; delivery: Delivery };
type StreamOutcome = "delivered" | "uncertain" | "failed" | "pending";
type ReplyStep = { id: string; action: SlackStreamAction };

const digestOf = (value: string) => Bun.CryptoHasher.hash("sha256", value, "hex");

type StepReceipt = Pick<Delivery, "status" | "receipt" | "retryAt">;
const stepState = (result: StepReceipt | undefined): StreamOutcome => {
  if (result?.status === "sending" || result?.status === "uncertain" || result?.status === "abandoned")
    return "uncertain";
  if (result?.status === "failed" && result.retryAt === null) return "failed";
  return result?.status === "delivered" ? "delivered" : "pending";
};

export const reconcileSlackStream = async ({
  conversationId,
  requestId,
  recipientId,
  text,
  dispatch,
}: {
  conversationId: string;
  requestId: string;
  recipientId: string;
  text: string;
  dispatch: (step: ReplyStep) => Promise<StepReceipt | undefined>;
}): Promise<StreamOutcome> => {
  if (!text.trim()) return "delivered";
  const parts = planReplySegments(conversationId, requestId, text);
  let streamId: string | null = null;
  for (const part of parts) {
    const action: SlackStreamAction = streamId
      ? { kind: "append", messageId: streamId, text: part.text }
      : { kind: "start", recipientId, text: part.text };
    const result = await dispatch({ id: part.id, action });
    const status = stepState(result);
    if (status !== "delivered") return streamId && status === "failed" ? "uncertain" : status;
    if (!result?.receipt || (streamId && result.receipt !== streamId)) return "uncertain";
    streamId = result.receipt;
  }
  if (!streamId) return "uncertain";
  const closed = await dispatch({
    id: digestOf(JSON.stringify([conversationId, requestId, "stop"])),
    action: { kind: "stop", messageId: streamId },
  });
  if (closed?.status === "delivered" && closed.receipt === streamId) return "delivered";
  return stepState(closed) === "pending" ? "pending" : "uncertain";
};

export const streamSlackReply = async ({
  ctx,
  event,
  requestId,
  running,
  stream,
  authorize,
  text,
}: {
  ctx: CommandContext;
  event: Inbound;
  requestId: string;
  running: Connection;
  stream: NonNullable<DeliveryTransport["stream"]>;
  authorize: () => Promise<DeliveryAuthorization>;
  text: string;
}) => {
  const planId = digestOf(JSON.stringify([event.conversationId, requestId]));
  const plan = await ctx.storage.records.read(ctx.storage.records.id(`reply-stream-plan/${planId}`));
  const digest = digestOf(text);
  const existing = schemaValue<{ schema: 1; digest: string }>(plan);
  if (existing && existing.digest !== digest) return "uncertain";
  if (!existing && !(await save(ctx.storage, plan, { schema: 1, digest }))) return "pending";
  const read = async (id: string) => {
    const record = await ctx.storage.records.read(ctx.storage.records.id(`reply-stream/${id}`));
    return { record, state: schemaValue<Operation>(record) };
  };
  const journal: DeliveryJournal = {
    read: async (id) => (await read(id)).state?.delivery,
    save: async (previous, next) => {
      const current = await read(previous.id);
      if (current.state?.delivery.revision !== previous.revision) return false;
      return save(ctx.storage, current.record, { ...current.state, delivery: next });
    },
  };
  const target = {
    teamId: event.teamId,
    channelId: event.channelId,
    threadTs: event.threadTs,
    generation: running.generation,
  };
  const dispatch = async ({ id, action }: ReplyStep) => {
    const permission = await authorize();
    if (permission === "pending") return { status: "queued" as const, receipt: null, retryAt: null };
    if (!permission) return { status: "abandoned" as const, receipt: null, retryAt: null };
    const captured = await read(id);
    const digest = digestOf(JSON.stringify(action));
    if (captured.state && captured.state.digest !== digest)
      return { status: "uncertain" as const, receipt: null, retryAt: null };
    const delivery: Delivery = captured.state?.delivery ?? {
      id,
      revision: 1,
      destination: event.channelId,
      target,
      grantId: `slack-binding:${event.channelId}:${event.generation}`,
      status: "queued",
      attempts: 0,
      receipt: null,
      error: null,
      retryAt: null,
      createdAt: Date.now(),
    };
    if (!captured.state && !(await save(ctx.storage, captured.record, { schema: 1, digest, delivery }))) return;
    if (delivery.status === "sending" && delivery.workerId !== running.runId)
      return (await recoverDelivery(journal, id, delivery)) ?? delivery;
    return dispatchDelivery({
      id,
      journal,
      transport: { post: () => stream({ target, action }) },
      loadText: async () => ("text" in action ? action.text : ""),
      authorize,
      workerId: running.runId ?? undefined,
    });
  };
  return reconcileSlackStream({
    conversationId: event.conversationId,
    requestId,
    recipientId: event.senderId,
    text,
    dispatch,
  });
};
