import type { CommandContext } from "@pstdio/sdk/extensions";
import { unavailable } from "./external-policy";
import { isMatchingRunReceipt } from "./run-schema";
import { loadRun } from "./runs";
import { wakeRunId } from "./storage";

// Channels supplies the occurrence from its confirmed Slack receipt, never a caller-selected session.
export async function alertSession(ctx: CommandContext, agentId: string, occurrenceId: string, deviceId: string) {
  const id = await wakeRunId(agentId, `routine:${occurrenceId}`);
  const run = (await loadRun(ctx.storage, id))?.run;
  if (
    !run?.sessionId ||
    run.projectId !== ctx.projectId ||
    run.agentId !== agentId ||
    run.deviceId !== deviceId ||
    run.triggerKind !== "routine" ||
    run.status !== "submitted" ||
    !run.admissionKey
  )
    throw unavailable();
  if (run.requestStatus === "completed" && run.exitCause === "completed") return run.sessionId;
  const receipt = await ctx.sessions.submissions.get({ key: run.admissionKey });
  if (
    !isMatchingRunReceipt(run, receipt) ||
    !(
      ["running", "awaiting-input"].includes(receipt.status) ||
      (receipt.status === "completed" && receipt.exitCause === "completed")
    )
  )
    throw unavailable();
  return run.sessionId;
}
