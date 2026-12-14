import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import type { AgentRun } from "./run-schema";
import type { loadRun } from "./runs";
import { saveRecords } from "./storage";
export const isTerminalRequest = (run: AgentRun) =>
  run.requestStatus === "completed" || run.requestStatus === "failed" || run.requestStatus === "cancelled";

export const isExpired = (error: unknown) => error instanceof Error && error.message === "expired_submission_key";

export async function recordExpired(
  ctx: ExtensionContextBase,
  saved: NonNullable<Awaited<ReturnType<typeof loadRun>>>,
) {
  if (isTerminalRequest(saved.run)) return saved.run;
  const updated: AgentRun = {
    ...saved.run,
    status: "refused",
    requestStatus: "failed",
    exitCause: "expired_submission_key",
    reason: "The session was deleted. Start a new conversation.",
    sessionId: null,
  };
  await saveRecords(ctx.storage, [
    { recordId: saved.record.recordId, expectedRevision: saved.record.revision, replace: updated },
  ]);
  return updated;
}
