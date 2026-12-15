import type { CommandContext } from "@pstdio/sdk/extensions";
import { type Inbound, readInbound, writeInbound } from "./inbound-store";
import { hasSkippedFiles, removeUnsubmittedFiles } from "./slack-files";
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
  // File outcomes are saved while the request is prepared, so the caller's copy can be older.
  const attachments = current.value.attachments;
  // A request problem takes precedence. Otherwise keep showing files that were left out.
  const problem = diagnostic ?? (hasSkippedFiles(current.value) ? "files_unavailable" : undefined);
  const saved = await writeInbound(ctx.storage, current.record, {
    ...request,
    ...(attachments ? { attachments } : {}),
    status,
    ...(problem ? { diagnostic: problem } : {}),
    ...(waitingForDeliveryId ? { waitingForDeliveryId } : {}),
  });
  if (saved && (status === "failed" || status === "skipped"))
    await removeUnsubmittedFiles(ctx, { ...current.value, ...request, attachments });
  if (saved) await ctx.events.emit(channelsChanged, { section: "conversations" });
  return saved;
};
