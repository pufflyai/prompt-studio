import {
  type Delivery,
  type DeliveryAuthorization,
  type DeliveryTransport,
  dispatchDelivery,
  recoverDelivery,
  type SlackStreamAction,
  type SlackTarget,
  sendingInterrupted,
} from "./delivery";
import { type InboundContext, replyJournal } from "./inbound-status";
import type { Inbound } from "./inbound-store";
import { planEarlierReplySegments, planReplySegments } from "./reply-segments";
import { type Connection, queueChanged, readDelivery, save, schemaValue } from "./store";

export const maxSlackStreamLength = 12_000;
type Operation = { schema: 1; digest: string; delivery: Delivery };
type StreamOutcome = "delivered" | "uncertain" | "failed" | "pending" | "abandoned";
type ReplyStep = { id: string; action: SlackStreamAction };

const digestOf = (value: string) => Bun.CryptoHasher.hash("sha256", value, "hex");

const stageStreamOperation = async (
  storage: InboundContext["storage"],
  event: Inbound,
  target: SlackTarget,
  { id, action }: ReplyStep,
) => {
  const { record, value } = await readDelivery(storage, id);
  const digest = digestOf(JSON.stringify(action));
  if (value) return value.payloadDigest === digest ? value : "uncertain";

  // Keep the receipt of any step saved before streaming used the Deliveries journal.
  const previous = schemaValue<Operation>(await storage.records.read(storage.records.id(`reply-stream/${id}`)));
  if (previous && previous.digest !== digest) return "uncertain";
  const delivery: Delivery = previous?.delivery ?? {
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
  const saved = await save(storage, record, {
    ...delivery,
    schema: 1,
    payloadDigest: digest,
    streamAction: action.kind,
    ...(action.kind === "start" ? {} : { expectedReceipt: action.messageId }),
  });
  if (!saved) return;
  queueChanged();
  return delivery;
};

type StepReceipt = Pick<Delivery, "status" | "receipt" | "retryAt">;
const startAction = (recipientId: string, text: string): SlackStreamAction => ({ kind: "start", recipientId, text });
const stepState = (result: StepReceipt | undefined): StreamOutcome => {
  if (result?.status === "sending" || result?.status === "uncertain") return "uncertain";
  if (result?.status === "abandoned") return "abandoned";
  if (result?.status === "failed" && result.retryAt === null) return "failed";
  return result?.status === "delivered" ? "delivered" : "pending";
};

export const reconcileSlackStream = async ({
  conversationId,
  requestId,
  recipientId,
  text,
  dispatch,
  stagedDigest = async () => undefined,
}: {
  conversationId: string;
  requestId: string;
  recipientId: string;
  text: string;
  dispatch: (step: ReplyStep) => Promise<StepReceipt | undefined>;
  /** The digest staged for a step, if any. */
  stagedDigest?: (id: string) => Promise<string | undefined>;
}): Promise<StreamOutcome> => {
  if (!text.trim()) return "delivered";
  // Appended segments build one Slack message, so a code block they cut stays open between them.
  // Keep the split and link spelling that produced the saved receipts. Two versions may
  // share a start but differ at a later append, so compare every staged action.
  let plans = [
    planReplySegments(conversationId, requestId, text, { continuous: true }),
    planReplySegments(conversationId, requestId, text, { continuous: true, previousLinks: true }),
    planEarlierReplySegments(conversationId, requestId, text),
  ];
  let streamId: string | null = null;
  for (let index = 0; index < plans[0]!.length; index++) {
    const actionFor = (value: string): SlackStreamAction =>
      streamId ? { kind: "append", messageId: streamId, text: value } : startAction(recipientId, value);
    const staged = await stagedDigest(plans[0]![index]!.id);
    if (staged !== undefined) {
      plans = plans.filter((parts) => {
        const part = parts[index];
        return part && staged === digestOf(JSON.stringify(actionFor(part.text)));
      });
      if (!plans.length) return "uncertain";
    }
    const part = plans[0]![index]!;
    const action = actionFor(part.text);
    const result = await dispatch({ id: part.id, action });
    const status = stepState(result);
    if (status !== "delivered") return status;
    if (!result?.receipt || (streamId && result.receipt !== streamId)) return "uncertain";
    streamId = result.receipt;
  }
  if (!streamId) return "uncertain";
  const closed = await dispatch({
    id: digestOf(JSON.stringify([conversationId, requestId, "stop"])),
    action: { kind: "stop", messageId: streamId },
  });
  if (closed?.status === "delivered" && closed.receipt === streamId) return "delivered";
  return closed?.status === "delivered" ? "uncertain" : stepState(closed);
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
  ctx: InboundContext;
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
  if (existing && existing.digest !== digest) return { status: "uncertain" as const };
  if (!existing && !(await save(ctx.storage, plan, { schema: 1, digest }))) return { status: "pending" as const };
  const journal = replyJournal(ctx, event);
  let waitingForDeliveryId: string | undefined;
  const target = {
    teamId: event.teamId,
    channelId: event.channelId,
    threadTs: event.threadTs,
    botUserId: event.botUserId,
    generation: running.generation,
  };
  const dispatch = async ({ id, action }: ReplyStep) => {
    const permission = await authorize();
    if (permission === "pending") return { status: "queued" as const, receipt: null, retryAt: null };
    if (!permission) return { status: "failed" as const, receipt: null, retryAt: null };
    const delivery = await stageStreamOperation(ctx.storage, event, target, { id, action });
    if (!delivery) return;
    if (delivery === "uncertain") return { status: "uncertain" as const, receipt: null, retryAt: null };
    const result = sendingInterrupted(delivery, running.runId ?? undefined)
      ? ((await recoverDelivery(journal, id, delivery)) ?? delivery)
      : await dispatchDelivery({
          id,
          journal,
          transport: { post: ({ authorize }) => stream({ target, action, authorize }) },
          loadText: async () => ("text" in action ? action.text : ""),
          authorize,
          workerId: running.runId ?? undefined,
        });
    if (result?.status === "uncertain" || result?.status === "sending") waitingForDeliveryId = id;
    return result;
  };
  const status = await reconcileSlackStream({
    conversationId: event.conversationId,
    requestId,
    recipientId: event.senderId,
    text,
    dispatch,
    async stagedDigest(id) {
      const { value } = await readDelivery(ctx.storage, id);
      if (value) return value.payloadDigest;
      return schemaValue<Operation>(await ctx.storage.records.read(ctx.storage.records.id(`reply-stream/${id}`)))
        ?.digest;
    },
  });
  return { status, waitingForDeliveryId };
};
