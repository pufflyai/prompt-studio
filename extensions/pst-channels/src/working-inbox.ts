import type { DeliveryTransport } from "./delivery";
import type { InboundContext } from "./inbound-status";
import { allowsInbound, type Inbound, type pendingInbound, readBinding, readInbound } from "./inbound-store";
import { firstReplyDelivery } from "./reply-delivery";
import { planStepIds } from "./reply-plan";
import { type Connection, deliveryJournal } from "./store";

const alreadyShown = async (ctx: InboundContext, event: Inbound) => {
  if (!event.requestId) return false;
  const plan = await deliveryJournal(ctx.storage).read(planStepIds(event, event.requestId).plan);
  if (plan?.status === "delivered" || plan?.status === "uncertain") return true;
  return event.status === "replying" && (await firstReplyDelivery(ctx, event, event.requestId))?.status === "delivered";
};

const candidate = async (ctx: InboundContext, id: string, running: Connection, first: boolean) => {
  const { value: event } = await readInbound(ctx.storage, id);
  if (!event || event.teamId !== running.teamId || event.appId !== running.inboundAppId) return;
  if (event.status === "uncertain" || (first && event.status === "queued")) return;
  if (first && event.status === "submitting" && !event.fileRetry && !event.attachments?.length) return;
  return event;
};

// The submission worker handles only the oldest request per conversation.
// Register the rest before a reply can release the previous owner's status.
// On restart the same bounded inbox rebuilds ownership before marker cleanup.
export const restoreWorking = async (
  ctx: InboundContext,
  items: Awaited<ReturnType<typeof pendingInbound>>,
  running: Connection,
  transport: DeliveryTransport,
  localGateway: () => Promise<boolean>,
) => {
  if (!ctx.startWorking || !ctx.workingIds) return;
  const seen = new Set<string>();
  const audiences = new Map<string, boolean>();
  const allowed = async (event: Inbound) => {
    const { value } = await readBinding(ctx.storage, event.channelId);
    return value && value.generation === event.generation && allowsInbound(value, event);
  };
  for (const {
    fields: { id, conversationId },
  } of items.records) {
    if (typeof id !== "string" || typeof conversationId !== "string") continue;
    const first = !seen.has(conversationId);
    seen.add(conversationId);
    if (ctx.workingIds.has(id)) continue;
    const event = await candidate(ctx, id, running, first);
    if (!event?.botUserId || !(await allowed(event)) || (await alreadyShown(ctx, event))) continue;
    const { channelId, threadTs, teamId, botUserId } = event;
    const key = `${channelId}:${botUserId}`;
    if (!audiences.has(key)) {
      const audience = await transport.audience?.({
        teamId,
        channelId,
        threadTs,
        botUserId,
        generation: running.generation,
      });
      audiences.set(key, audience === true);
    }
    if (audiences.get(key) && (await localGateway()) && (await allowed(event))) ctx.startWorking(event);
  }
  ctx.statusReady?.();
};
