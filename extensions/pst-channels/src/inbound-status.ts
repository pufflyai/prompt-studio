import type { CommandContext } from "@pstdio/sdk/extensions";
import { type Inbound, readInbound, writeInbound } from "./inbound-store";
import { hasSkippedFiles, removeQueuedFiles, saveWithCleanup, unsubmittedFiles } from "./slack-files";
import { channelsChanged } from "./store";

export type InboundContext = CommandContext & {
  clearReaction?: (event: Inbound) => void;
};

// The durable inbox owns eligibility across restarts. Claim it once after
// Slack confirms the audience, even when file preparation needs another pass.
export const admissionAcknowledgement = (ctx: CommandContext, event: Inbound, allow: () => Promise<boolean>) => {
  if (!event.acknowledgementPending) return;
  return {
    messageTs: event.messageTs,
    async authorize() {
      const { record, value } = await readInbound(ctx.storage, event.id);
      if (value?.status !== "submitting" || !value.acknowledgementPending) return false;
      const { acknowledgementPending: _, ...claimed } = value;
      return (await writeInbound(ctx.storage, record, claimed)) && allow();
    },
  };
};

export const setInboundStatus = async (
  ctx: InboundContext,
  event: Inbound,
  status: Inbound["status"],
  diagnostic?: string,
  waitingForDeliveryId?: string,
) => {
  const current = await readInbound(ctx.storage, event.id);
  if (current.value?.status !== event.status) return false;
  const {
    acknowledgementPending: _staleAcknowledgement,
    diagnostic: _previousDiagnostic,
    waitingForDeliveryId: _previousDelivery,
    attachments: _staleAttachments,
    fileRetry: _staleRetry,
    ...request
  } = event;
  // File outcomes are saved while the request is prepared, so the caller's copy can be older.
  const { attachments, fileRetry } = current.value;
  // Keep showing files that were left out alongside any later request problem.
  const problem = [diagnostic, hasSkippedFiles(current.value) ? "files_unavailable" : undefined]
    .filter(Boolean)
    .join(" ");
  const next: Inbound = {
    ...request,
    ...(status === "submitting" && current.value.acknowledgementPending
      ? { acknowledgementPending: true as const }
      : {}),
    ...(attachments ? { attachments } : {}),
    ...(fileRetry ? { fileRetry } : {}),
    status,
    ...(problem ? { diagnostic: problem } : {}),
    ...(waitingForDeliveryId ? { waitingForDeliveryId } : {}),
  };
  const ended = status === "failed" || status === "skipped";
  const cleanup = ended ? unsubmittedFiles(next) : [];
  const saved = await saveWithCleanup(ctx.storage, current.record, next, cleanup);
  if (saved && (ended || status === "completed" || status === "uncertain")) ctx.clearReaction?.(event);
  if (saved && cleanup.length) await removeQueuedFiles(ctx).catch(() => undefined);
  if (saved) await ctx.events.emit(channelsChanged, { section: "conversations" });
  return saved;
};
