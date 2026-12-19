import type { CommandContext } from "@pstdio/sdk/extensions";
import { unavailable } from "./external-policy";
import { loadRun, wakeRunId } from "./runs";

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
    run.requestStatus !== "completed" ||
    run.exitCause !== "completed"
  )
    throw unavailable();
  return run.sessionId;
}
