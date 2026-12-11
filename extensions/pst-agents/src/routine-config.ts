import { z } from "zod";

export const routineSettings = z.strictObject({
  agentId: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  timezone: z
    .string()
    .min(1)
    .max(100)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, "Choose an IANA timezone."),
  overlap: z.enum(["skip", "coalesce"]),
  prompt: z
    .string()
    .max(32_000)
    .refine((value) => value.trim().length > 0, "Enter a task.")
    .refine((value) => new TextEncoder().encode(value).byteLength <= 32 * 1024, "Keep the task within 32 KiB."),
  check: z.strictObject({
    command: z.array(z.string().min(1).max(1024)).min(1).max(32),
    timeoutMs: z.number().int().min(100).max(30_000).default(10_000),
  }),
});
export const checkResult = z.strictObject({
  wakeAgent: z.boolean(),
  context: z.unknown().optional(),
  checkpointCandidate: z.string().max(4096).optional(),
});
export const routineSchema = routineSettings.omit({ prompt: true, check: true }).extend({
  id: z.string(),
  deviceId: z.string(),
  revision: z.string(),
  enabled: z.boolean(),
  nextDueAt: z.string(),
  lastEvaluatedAt: z.string().nullable(),
  successfulCheckpoint: z.string().nullable(),
  activeOccurrenceId: z.string().nullable(),
  pendingOccurrenceId: z.string().nullable(),
  active: z.boolean(),
});
export type Routine = z.infer<typeof routineSchema>;
export type RoutineSettings = z.input<typeof routineSettings>;

export function localTime(timezone: string, date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return `${parts.find((part) => part.type === "hour")?.value}:${parts.find((part) => part.type === "minute")?.value}`;
}

// UTC minutes distinguish the repeated autumn hour. A missing spring minute has no occurrence.
export function nextOccurrence(time: string, timezone: string, after: Date) {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  for (let minute = Math.floor(after.getTime() / 60_000) + 1, end = minute + 49 * 60; minute < end; minute++) {
    const date = new Date(minute * 60_000);
    if (formatter.format(date) === time) return date.toISOString();
  }
  throw new Error("The next daily occurrence is unavailable.");
}
