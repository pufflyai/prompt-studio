import type { CommandContext } from "@pstdio/sdk/extensions";
import { type Inbound, readInbound } from "./inbound-store";
import { channelsChanged, save } from "./store";

export const setInboundStatus = async (
  ctx: CommandContext,
  event: Inbound,
  status: Inbound["status"],
  diagnostic?: string,
  waitingForDeliveryId?: string,
) => {
  const current = await readInbound(ctx.storage, event.id);
  if (current.value?.status !== event.status) return false;
  const {
    customReplyDigest: _draft,
    diagnostic: _previousDiagnostic,
    waitingForDeliveryId: _previousDelivery,
    ...request
  } = event;
  const customReplyDigest = current.value.customReplyDigest;
  const retain = status === "replying" && customReplyDigest;
  const saved = await save(
    ctx.storage,
    current.record,
    {
      ...request,
      ...(retain ? { customReplyDigest } : {}),
      status,
      ...(diagnostic ? { diagnostic } : {}),
      ...(waitingForDeliveryId ? { waitingForDeliveryId } : {}),
    },
    customReplyDigest && !retain ? null : undefined,
  );
  if (saved) await ctx.events.emit(channelsChanged, { section: "conversations" });
  return saved;
};
