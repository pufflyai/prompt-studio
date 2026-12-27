import { z } from "zod";

export const routinePrompt = z
  .string()
  .max(32_000)
  .refine((value) => value.trim().length > 0, "Enter a prompt.")
  .refine((value) => new TextEncoder().encode(value).byteLength <= 32 * 1024, "Keep the prompt within 32 KiB.");

export const routineSettings = z.strictObject({
  cadence: z.enum(["hourly", "every-two-hours", "every-four-hours", "daily", "weekly"]).optional(),
  agentId: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(100).default("Routine"),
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
  overlap: z.enum(["skip", "coalesce"]).default("skip"),
  prompt: routinePrompt,
});
export const routineSchema = routineSettings.omit({ prompt: true }).extend({
  id: z.string(),
  deviceId: z.string(),
  revision: z.string(),
  enabled: z.boolean(),
  deleting: z.literal(true).optional(),
  nextDueAt: z.string(),
  lastEvaluatedAt: z.string().nullable(),
  successfulCheckpoint: z.string().nullable(),
  activeOccurrenceId: z.string().nullable(),
  pendingOccurrenceId: z.string().nullable(),
  active: z.boolean(),
  conversation: z.object({ root: z.string(), uses: z.number().int().positive() }).nullish(),
});
export type Routine = z.infer<typeof routineSchema>;
export type RoutineSettings = z.input<typeof routineSettings>;

export function isInterval(cadence: Routine["cadence"]) {
  return cadence === "hourly" || cadence === "every-two-hours" || cadence === "every-four-hours";
}

// UTC minutes distinguish the repeated autumn hour. A missing spring minute has no occurrence.
export function nextOccurrence(time: string, timezone: string, after: Date, cadence: Routine["cadence"] = "daily") {
  if (isInterval(cadence)) {
    const hours = { hourly: 1, "every-two-hours": 2, "every-four-hours": 4 };
    const interval = hours[cadence] * 3_600_000;
    return new Date((Math.floor(after.getTime() / interval) + 1) * interval).toISOString();
  }
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const weekday = cadence === "weekly" ? new Intl.DateTimeFormat("en", { timeZone: timezone, weekday: "short" }) : null;
  // Allow for a missing local minute and try the following day or Monday.
  const windowHours = weekday ? 15 * 24 : 49;
  for (let minute = Math.floor(after.getTime() / 60_000) + 1, end = minute + windowHours * 60; minute < end; minute++) {
    const date = new Date(minute * 60_000);
    // A local Monday can only fall on Sunday, Monday or Tuesday in UTC.
    if (weekday && date.getUTCDay() >= 3 && date.getUTCDay() <= 6) {
      minute += (7 - date.getUTCDay()) * 1440 - date.getUTCHours() * 60 - date.getUTCMinutes() - 1;
      continue;
    }
    if (formatter.format(date) === time && (!weekday || weekday.format(date) === "Mon")) return date.toISOString();
  }
  throw new Error(`The next ${cadence} occurrence is unavailable.`);
}
