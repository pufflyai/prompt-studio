import { z } from "zod";
import { extensionResourceRefSchema } from "./extensions";
import { jsonObjectSchema } from "./extensions/common";

export const RUN_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export const automationRunStatusSchema = z.enum(["queued", "running", "succeeded", "failed", "cancelled", "rejected"]);

export const createAutomationRunInputSchema = z
  .object({
    commandId: z.string().min(1),
    /** Keep the run queued until this ISO timestamp. */
    notBefore: z.iso.datetime({ offset: true }).optional(),
    input: z
      .object({
        workspaceId: z.string().optional(),
        params: jsonObjectSchema.optional(),
        resource: extensionResourceRefSchema.optional(),
        metadata: jsonObjectSchema.optional(),
      })
      .strict(),
  })
  .strict();

export const automationRunErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  retryable: z.boolean(),
});

export const automationRunSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  commandId: z.string(),
  status: automationRunStatusSchema,
  createdAt: z.string(),
  notBefore: z.string().optional(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  result: z.unknown().nullable(),
  error: automationRunErrorSchema.nullable(),
});

export const automationRunEventSchema = z.object({
  cursor: z.number().int().nonnegative(),
  runId: z.string(),
  type: z.string(),
  payload: jsonObjectSchema,
  createdAt: z.string(),
});

export const listAutomationRunEventsResponseSchema = z.object({ events: z.array(automationRunEventSchema) });

export type AutomationRunStatus = z.infer<typeof automationRunStatusSchema>;
export type CreateAutomationRunInput = z.infer<typeof createAutomationRunInputSchema>;
export type AutomationRunError = z.infer<typeof automationRunErrorSchema>;
export type AutomationRun = z.infer<typeof automationRunSchema>;
export type AutomationRunEvent = z.infer<typeof automationRunEventSchema>;
export type ListAutomationRunEventsResponse = z.infer<typeof listAutomationRunEventsResponseSchema>;
