import { type CommandContext, commandRef } from "@pstdio/sdk/extensions";
import { confirmedReply } from "./activity-details";
import { routineReport, visibleRoutineReply } from "./routine-reply";
import { loadRoutine, type Occurrence } from "./routine-store";
import type { AgentRun } from "./run-schema";
import { address, runKey, type SupervisorEdit } from "./storage";

async function retainReply(
  ctx: CommandContext,
  run: AgentRun,
  answer: NonNullable<Awaited<ReturnType<typeof confirmedReply>>>,
  edits: SupervisorEdit[],
) {
  const preview = visibleRoutineReply(answer);
  if (!preview) return;
  const record = await ctx.storage.records.get(address(ctx.storage.records, runKey(run.id)));
  if (!record) return;
  edits.push({ target: record, set: { "/routineReply": preview } });
}

const notify = commandRef<
  { routineId: string; routineRevision: string; occurrenceId: string; message: string },
  { queued: boolean; retry?: boolean }
>({
  extensionId: "pstdio.channels",
  id: "supervisor-alert",
});

export async function notifyChannel(
  ctx: CommandContext,
  occurrence: Occurrence,
  run: AgentRun,
  worker: boolean,
  edits: SupervisorEdit[],
  canNotify: boolean,
) {
  if (
    !run.admissionKey ||
    run.triggerKind !== "routine" ||
    run.routineId !== occurrence.routineId ||
    run.routineRevision !== occurrence.revision
  )
    return;
  const receipt = await ctx.sessions.submissions.get({ key: run.admissionKey });
  if (!receipt || receipt.requestId !== run.requestId || receipt.sessionId !== run.sessionId) return;
  if (!receipt.assistantMessageIds.length) return;
  const answer = await confirmedReply(ctx, receipt, true);
  if (canNotify && answer === undefined) return worker ? "retry" : "defer";
  if (!answer) return;
  await retainReply(ctx, run, answer, edits);
  if (!canNotify) return;
  const message = routineReport(answer)?.channel;
  if (!message) return;
  if (!worker) return "defer";
  return queueAlert(ctx, occurrence, message);
}

async function queueAlert(ctx: CommandContext, occurrence: Occurrence, message: string) {
  if (!ctx.invocation.authority) return "channel_unavailable";
  // Pause or Off may have completed while we were waiting for the transcript.
  const { agent, routine } = await loadRoutine(ctx, occurrence.routineId);
  if (!agent.enabled || !routine.enabled || routine.revision !== occurrence.revision) return;
  const result = await ctx.commands.execute(notify, {
    params: {
      routineId: occurrence.routineId,
      routineRevision: occurrence.revision,
      occurrenceId: occurrence.id,
      message,
    },
  });
  if (result.ok && result.value?.retry) return "retry";
  if (!result.ok && result.status === "rejected" && result.code === "extension_overloaded") return "retry";
  return result.ok && result.value?.queued ? "channel_queued" : "channel_unavailable";
}
