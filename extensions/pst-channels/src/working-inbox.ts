import type { InboundContext } from "./inbound-status";
import {
  allowsInbound,
  type Inbound,
  type pendingInbound,
  readBinding,
  readInbound,
  replyIsWaiting,
} from "./inbound-store";
import { firstReplyDelivery } from "./reply-delivery";
import { planMayBeVisible, planStepIds } from "./reply-plan";
import { type Connection, currentDelivery, deliveryJournal } from "./store";

const alreadyShown = async (ctx: InboundContext, event: Inbound) => {
  if (!event.requestId) return false;
  const plan = await deliveryJournal(ctx.storage).read(planStepIds(event, event.requestId).plan);
  if (plan && planMayBeVisible(plan)) return true;
  return event.status === "replying" && (await firstReplyDelivery(ctx, event, event.requestId))?.status === "delivered";
};

const candidate = async (ctx: InboundContext, id: string, running: Connection, first: boolean) => {
  const { value: event } = await readInbound(ctx.storage, id);
  if (!event?.botUserId || event.teamId !== running.teamId || event.appId !== running.inboundAppId) return;
  if (!currentDelivery(running, event.connectionGeneration)) return;
  if (first && event.status === "submitting" && !ctx.restoring?.()) return;
  if (event.status === "uncertain" || (await alreadyShown(ctx, event))) return;
  // A new head gets its normal admission check. A blocked follow-up can stay
  // queued indefinitely, and a submitting request may already have a receipt.
  if (first && event.status === "queued" && !(await replyIsWaiting(ctx.storage, event))) return;
  const { value } = await readBinding(ctx.storage, event.channelId);
  if (value?.generation === event.generation && allowsInbound(value, event)) return event;
};

// Rebuild all owners before cleanup. The gateway independently checks Slack's
// audience for restored requests so a slow lookup cannot stall delivery.
export const restoreWorking = async (
  ctx: InboundContext,
  items: Awaited<ReturnType<typeof pendingInbound>>,
  running: Connection,
  localGateway: () => Promise<boolean>,
) => {
  if (!ctx.restoreOwner || !ctx.workingIds) return;
  const seen = new Set<string>();
  for (const {
    fields: { id, conversationId },
  } of items.records) {
    if (typeof id !== "string" || typeof conversationId !== "string") continue;
    const first = !seen.has(conversationId);
    seen.add(conversationId);
    if (ctx.workingIds.has(id)) continue;
    const event = await candidate(ctx, id, running, first);
    if (event && (await localGateway())) ctx.restoreOwner(event);
  }
  ctx.statusReady?.();
};
