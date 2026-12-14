import { z } from "zod";
import type { AgentRun } from "./run-schema";

export function activityExcerpt(text: string, limit = 4096) {
  const bytes = new TextEncoder().encode(text.slice(0, limit + 1));
  return {
    text: new TextDecoder().decode(bytes.subarray(0, limit), { stream: true }),
    truncated: bytes.length > limit,
  };
}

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
    if (!parsed || typeof parsed !== "object" || !Object.hasOwn(parsed, "channel")) return;
    const activity = reply.safeParse(parsed).data?.activity;
    if (activity) return { activity, channel: report.safeParse(parsed).data?.channel };
  } catch {
    return;
  }
}

export function visibleRoutineReply(answer: NonNullable<AgentRun["routineReply"]>) {
  const report = routineReport(answer);
  // Only a paired report carries a separate audience. Custom routines can
  // mention a release channel or activity in their ordinary output.
  if (!report && /"activity"\s*:/i.test(answer.text) && /"channel"\s*:/i.test(answer.text)) return null;
  return {
    ...activityExcerpt(report?.activity ?? answer.text),
    ...(answer.createdAt == null ? {} : { createdAt: answer.createdAt }),
  };
}
