import type { CommandContext } from "@pstdio/sdk/extensions";
import { type Inbound, readInbound } from "./inbound-store";
import { hasSkippedFiles, removeQueuedFiles, saveWithCleanup, unsubmittedFiles } from "./slack-files";
import { channelsChanged } from "./store";

export type InboundContext = CommandContext & {
  addReaction?: (event: Inbound) => void;
  clearReaction?: (event: Inbound) => void;
};

// Both the first confirmed write and terminal status can request cleanup
// during one reply pass. Keep the terminal callback as a recovery fallback.
export const replyContext = (ctx: InboundContext): InboundContext => {
  let cleared = false;
  return {
    ...ctx,
    clearReaction(event) {
      if (!cleared) ctx.clearReaction?.(event);
      cleared = true;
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
    customReplyDigest: _draft,
    diagnostic: _previousDiagnostic,
    waitingForDeliveryId: _previousDelivery,
    attachments: _staleAttachments,
    fileRetry: _staleRetry,
    ...request
  } = event;
  // File outcomes are saved while the request is prepared, so the caller's copy can be older.
  const { attachments, fileRetry, customReplyDigest } = current.value;
  const retain = status === "replying" && customReplyDigest;
  // Keep showing files that were left out alongside any later request problem.
  const problem = [diagnostic, hasSkippedFiles(current.value) ? "files_unavailable" : undefined]
    .filter(Boolean)
    .join(" ");
  const next: Inbound = {
    ...request,
    ...(retain ? { customReplyDigest } : {}),
    ...(attachments ? { attachments } : {}),
    ...(fileRetry ? { fileRetry } : {}),
    status,
    ...(problem ? { diagnostic: problem } : {}),
    ...(waitingForDeliveryId ? { waitingForDeliveryId } : {}),
  };
  const ended = status === "failed" || status === "skipped";
  const cleanup = ended ? unsubmittedFiles(next) : [];
  const saved = await saveWithCleanup(ctx.storage, current.record, next, cleanup, !!customReplyDigest && !retain);
  if (saved && (ended || status === "completed" || status === "uncertain")) ctx.clearReaction?.(event);
  if (saved && cleanup.length) await removeQueuedFiles(ctx).catch(() => undefined);
  if (saved) await ctx.events.emit(channelsChanged, { section: "conversations" });
  return saved;
};
