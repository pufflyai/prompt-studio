import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import type { AgentRun } from "./run-schema";
import type { loadRun } from "./runs";
import { requireSaved, saveRecords } from "./storage";
export const isTerminalRequest = (run: AgentRun) =>
  run.requestStatus === "completed" || run.requestStatus === "failed" || run.requestStatus === "cancelled";

export function terminalRunRequestStatus(status: string | undefined) {
  if (status === "disconnected") return "failed";
  if (status === "completed" || status === "failed" || status === "cancelled") return status;
}

export async function hasFinishedScheduledSession(ctx: ExtensionContextBase, run: AgentRun) {
  if (run.triggerKind !== "scheduled" || !run.sessionId) return false;
  return Boolean(terminalRunRequestStatus((await ctx.sessions.get(run.sessionId))?.status));
}

export class RunReceiptUnavailable extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : "The host receipt is unavailable.", { cause });
  }
}

export async function saveRunRefusal(
  ctx: ExtensionContextBase,
  { record, run }: NonNullable<Awaited<ReturnType<typeof loadRun>>>,
  reason: string,
) {
  if (run.status === "abandoned") return;
  const edits = [
    {
      recordId: record.recordId,
      expectedRevision: record.revision,
      replace: {
        ...run,
        status: "refused",
        reason: reason.slice(0, 512),
      },
    },
  ];
  if (run.triggerKind === "scheduled") {
    // Refusal must not erase a concurrent worker's submission claim.
    requireSaved(await ctx.storage.records.commitIfCurrent({ operationId: crypto.randomUUID(), edits }));
    return;
  }
  await saveRecords(ctx.storage, edits);
}

export const expiredRunReason = "The session was deleted. Start a new conversation.";

export const isExpired = (error: unknown) => error instanceof Error && error.message === "expired_submission_key";

export async function recordExpired(
  ctx: ExtensionContextBase,
  saved: NonNullable<Awaited<ReturnType<typeof loadRun>>>,
) {
  if (saved.run.status === "abandoned" || isTerminalRequest(saved.run)) return saved.run;
  const updated: AgentRun = {
    ...saved.run,
    status: "refused",
    requestStatus: "failed",
    exitCause: "expired_submission_key",
    reason: expiredRunReason,
    sessionId: null,
  };
  await saveRecords(ctx.storage, [
    { recordId: saved.record.recordId, expectedRevision: saved.record.revision, replace: updated },
  ]);
  return updated;
}

export async function recoverMissingRunReceipt(
  ctx: ExtensionContextBase,
  saved: NonNullable<Awaited<ReturnType<typeof loadRun>>>,
) {
  const { run } = saved;
  if (!run.sessionId || isTerminalRequest(run)) return run;
  return (await ctx.sessions.get(run.sessionId)) === null ? recordExpired(ctx, saved) : run;
}
