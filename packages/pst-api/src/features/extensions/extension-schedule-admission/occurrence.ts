import { z } from "zod";

export const automationRunSchema = z.object({
  runId: z.string(),
  scheduleId: z.string(),
  scheduledFor: z.iso.datetime(),
  deviceId: z.string(),
  status: z.enum(["started", "completed", "failed", "skipped"]),
});

export const automationRunId = (projectId: string, scheduleId: string, scheduledFor: string) =>
  `run:${JSON.stringify([projectId, scheduleId, scheduledFor])}`;
