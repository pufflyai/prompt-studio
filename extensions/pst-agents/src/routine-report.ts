import { type CommandContext, commandRef } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { confirmedReply } from "./activity-details";
import type { Occurrence } from "./routine-store";
import type { AgentRun } from "./run-schema";

const report = z.strictObject({
  activity: z.string().trim().min(1),
  channel: z.string().trim().min(1).max(3000).nullish(),
});

export function routineReport(answer: { text: string; truncated: boolean } | null | undefined) {
  if (!answer || answer.truncated) return;
  const text = answer.text.trim();
  const fenced = /^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i.exec(text);
  try {
    return report.safeParse(JSON.parse(fenced?.[1] ?? text)).data;
  } catch {
    return;
  }
}

const notify = commandRef<{ routineId: string; occurrenceId: string; message: string }, { queued: boolean }>({
  extensionId: "pstdio.channels",
  id: "supervisor-alert",
});

export async function notifyChannel(ctx: CommandContext, occurrence: Occurrence, run: AgentRun) {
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
  const answer = await confirmedReply(ctx, receipt);
  if (answer === undefined) return "retry";
  const message = routineReport(answer)?.channel;
  if (!message) return;
  if (ctx.invocation.authority?.subject?.kind !== "automation") return "retry";
  const result = await ctx.commands.execute(notify, {
    params: { routineId: occurrence.routineId, occurrenceId: occurrence.id, message },
  });
  return result.ok && result.value?.queued ? "channel_queued" : "channel_unavailable";
}
