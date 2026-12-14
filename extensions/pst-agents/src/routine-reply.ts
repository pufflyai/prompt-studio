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

type Answer = { text: string; truncated: boolean };

function parseReply(answer: Answer) {
  const text = answer.text.trim();
  // The other audience's field can be beyond the byte limit.
  if (answer.truncated && /"(?:activity|channel)"\s*:/i.test(text)) return null;
  const fenced = /^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i.exec(text);
  try {
    if (!answer.truncated) {
      const parsed: unknown = JSON.parse(fenced?.[1] ?? text);
      // Only a top-level pair selects separate audiences. Custom reports may
      // contain the same keys in release metadata or lists of events.
      if (
        !parsed ||
        typeof parsed !== "object" ||
        !Object.hasOwn(parsed, "activity") ||
        !Object.hasOwn(parsed, "channel")
      )
        return;
      const activity = reply.safeParse(parsed).data?.activity;
      return activity ? { activity, channel: report.safeParse(parsed).data?.channel } : null;
    }
  } catch {
    // Plain text is also a valid routine reply.
  }
  if (/"activity"\s*:/i.test(text) && /"channel"\s*:/i.test(text)) return null;
}

export function routineReport(answer: Answer | null | undefined) {
  return answer ? (parseReply(answer) ?? undefined) : undefined;
}

export function visibleRoutineReply(answer: NonNullable<AgentRun["routineReply"]>) {
  const report = parseReply(answer);
  if (report === null) return null;
  return {
    ...activityExcerpt(report?.activity ?? answer.text),
    ...(answer.createdAt == null ? {} : { createdAt: answer.createdAt }),
  };
}
