import { type CommandContext, commandRef } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { confirmedReply } from "./activity-details";
import type { Occurrence } from "./routine-store";
import type { AgentRun } from "./run-schema";

const reply = z.object({ activity: z.string().trim().min(1) });
const report = z.strictObject({
  ...reply.shape,
  channel: z.string().trim().min(1).max(3000).nullish(),
});

export function routineReport(answer: { text: string; truncated: boolean } | null | undefined) {
  if (!answer || answer.truncated) return;
  const text = answer.text.trim();
  const fenced = /^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i.exec(text);
  try {
    const parsed: unknown = JSON.parse(fenced?.[1] ?? text);
    const activity = reply.safeParse(parsed).data?.activity;
    if (activity) return { activity, channel: report.safeParse(parsed).data?.channel };
  } catch {
    return;
  }
}

const notify = commandRef<{ routineId: string; occurrenceId: string; message: string }, { queued: boolean }>({
  extensionId: "pstdio.channels",
  id: "supervisor-alert",
});

export async function notifyChannel(ctx: CommandContext, occurrence: Occurrence, run: AgentRun, worker: boolean) {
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
  if (!worker) return "defer";
  const answer = await confirmedReply(ctx, receipt);
  if (answer === undefined) return "retry";
  const message = routineReport(answer)?.channel;
  if (!message) return;
  if (ctx.invocation.authority?.subject?.kind !== "automation") return "channel_unavailable";
  const result = await ctx.commands.execute(notify, {
    params: { routineId: occurrence.routineId, occurrenceId: occurrence.id, message },
  });
  return result.ok && result.value?.queued ? "channel_queued" : "channel_unavailable";
}
