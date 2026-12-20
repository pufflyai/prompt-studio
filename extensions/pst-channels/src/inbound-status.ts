import type { CommandContext } from "@pstdio/sdk/extensions";
import { forgetAnswerDecision } from "./answer-decision";
import type { DeliveryJournal } from "./delivery";
import { type Inbound, readInbound } from "./inbound-store";
import { hasSkippedFiles, removeQueuedFiles, saveWithCleanup, unsubmittedFiles } from "./slack-files";
import { channelsChanged, deliveryJournal } from "./store";

export type InboundContext = CommandContext & {
  workingIds?: Pick<ReadonlySet<string>, "has">;
  startWorking?: (event: Inbound) => void;
  restoreOwner?: (event: Inbound) => void;
  stopWorking?: (event: Inbound, posted?: boolean) => void;
  restoring?: () => boolean;
  statusReady?: () => void;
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

// A terminal receipt can fail to persist after Slack has already responded.
// Clear before saving, keeping eyes on requests scheduled for another attempt.
export const replyJournal = (ctx: InboundContext, event: Inbound): DeliveryJournal => {
  const journal = deliveryJournal(ctx.storage);
  return {
    read: journal.read,
    save(previous, next) {
      if (next.status === "delivered" || next.status === "uncertain") ctx.stopWorking?.(event, true);
      if (
        next.status === "delivered" ||
        next.status === "uncertain" ||
        (next.status === "failed" && next.retryAt === null)
      )
        ctx.clearReaction?.(event);
      return journal.save(previous, next);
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
    replyFiles: _files,
    diagnostic: _previousDiagnostic,
    waitingForDeliveryId: _previousDelivery,
    attachments: _staleAttachments,
    fileRetry: _staleRetry,
    ...request
  } = event;
  // File outcomes are saved while the request is prepared, so the caller's copy can be older.
  const { attachments, fileRetry, customReplyDigest } = current.value;
  const draft = retainDraft(current.value, status);
  // Keep showing files that were left out alongside any later request problem.
  const fileProblem = attachments?.some((file) => file.skipped === "missing_scope")
    ? "files_scope"
    : "files_unavailable";
  const problem = [diagnostic, hasSkippedFiles(current.value) ? fileProblem : undefined].filter(Boolean).join(" ");
  const next: Inbound = {
    ...request,
    ...draft,
    ...(attachments ? { attachments } : {}),
    ...(fileRetry ? { fileRetry } : {}),
    status,
    ...(problem ? { diagnostic: problem } : {}),
    ...(waitingForDeliveryId ? { waitingForDeliveryId } : {}),
  };
  const ended = status === "failed" || status === "skipped";
  const cleanup = ended ? unsubmittedFiles(next) : [];
  // A request's final status ends its decided answer too.
  const removals = ended || status === "completed" ? await forgetAnswerDecision(ctx.storage, next) : [];
  const saved = await saveWithCleanup(
    ctx.storage,
    current.record,
    next,
    cleanup,
    !!customReplyDigest && !draft,
    removals,
  );
  if (saved && (ended || status === "completed" || status === "uncertain")) {
    ctx.stopWorking?.(event);
    ctx.clearReaction?.(event);
  }
  if (saved && cleanup.length) await removeQueuedFiles(ctx).catch(() => undefined);
  if (saved) await ctx.events.emit(channelsChanged, { section: "conversations" });
  return saved;
};

const retainDraft = ({ customReplyDigest, replyFiles }: Inbound, status: Inbound["status"]) => {
  if (customReplyDigest && (status === "replying" || (status === "uncertain" && replyFiles)))
    return { customReplyDigest, ...(replyFiles ? { replyFiles } : {}) };
};
