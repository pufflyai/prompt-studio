import type { CommandContext } from "@pstdio/sdk/extensions";
import { type Inbound, readInbound, writeInbound } from "./inbound-store";
import { channelsChanged } from "./store";

export const setInboundStatus = async (
  ctx: CommandContext,
  event: Inbound,
  status: Inbound["status"],
  diagnostic?: string,
  waitingForDeliveryId?: string,
) => {
  const current = await readInbound(ctx.storage, event.id);
  if (current.value?.status !== event.status) return false;
  const { diagnostic: _previousDiagnostic, waitingForDeliveryId: _previousDelivery, ...request } = event;
  const saved = await writeInbound(ctx.storage, current.record, {
    ...request,
    status,
    ...(diagnostic ? { diagnostic } : {}),
    ...(waitingForDeliveryId ? { waitingForDeliveryId } : {}),
  });
  if (saved) await ctx.events.emit(channelsChanged, { section: "conversations" });
  return saved;
};
