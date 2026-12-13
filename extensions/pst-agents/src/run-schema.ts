import { z } from "zod";

export const runSchema = z.strictObject({
  id: z.string(),
  projectId: z.string(),
  agentId: z.string(),
  createdAt: z.string(),
  promptHash: z.string(),
  harness: z.string(),
  model: z.string().optional(),
  params: z.record(z.string(), z.union([z.string(), z.boolean()])).optional(),
  workspaceId: z.string(),
  contextWorkspaceId: z.string().optional(),
  configRevision: z.string(),
  identityRevision: z.string(),
  memoryRevision: z.string(),
  learningPolicyRevision: z.string().optional(),
  status: z.enum(["submitting", "submitted", "uncertain", "refused", "abandoned"]),
  sessionId: z.string().nullable(),
  submissionStarted: z.boolean().optional(),
  admissionKey: z.string().optional(),
  agentName: z.string().optional(),
  deviceId: z.string().optional(),
  requestId: z.string().optional(),
  requestStatus: z
    .enum(["accepted", "queued", "running", "awaiting-input", "completed", "failed", "cancelled"])
    .optional(),
  exitCause: z.string().optional(),
  triggerKind: z.enum(["manual", "routine", "learning"]).optional(),
  routineId: z.string().optional(),
  routineRevision: z.string().optional(),
  reason: z.string().optional(),
});
export type AgentRun = z.infer<typeof runSchema>;
