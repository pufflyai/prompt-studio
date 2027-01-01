import type { ExtensionStorageApi, SessionSubmissionReceipt, StorageRecord } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { type Agent, supervisorName } from "./profiles";
import { hash, readMarkdown, runKey } from "./storage";

export const taskFiles = z
  .array(z.strictObject({ fileId: z.string().min(1).max(128), name: z.string().min(1).max(512) }))
  .max(100);

const replyPreview = z.object({ text: z.string().max(4096), truncated: z.boolean(), createdAt: z.number().optional() });

export const runSchema = z.strictObject({
  id: z.string(),
  projectId: z.string(),
  agentId: z.string(),
  createdAt: z.string(),
  promptHash: z.string(),
  profileInstructions: z.string().max(4000).optional(),
  attachments: taskFiles.optional(),
  harness: z.string(),
  model: z.string().optional(),
  params: z.record(z.string(), z.union([z.string(), z.boolean()])).optional(),
  workspaceId: z.string(),
  threadId: z.string().optional(),
  targetSessionId: z.string().optional(),
  previousRunId: z.string().optional(),
  contextWorkspaceId: z.string().optional(),
  configRevision: z.string(),
  profileGeneration: z.string().optional(),
  identityRevision: z.string(),
  memoryRevision: z.string(),
  status: z.enum(["submitting", "submitted", "uncertain", "refused", "abandoned"]),
  sessionId: z.string().nullable(),
  submissionStarted: z.boolean().optional(),
  admissionKey: z.string().optional(),
  admissionOwner: z.string().optional(),
  agentName: z.string().optional(),
  deviceId: z.string().optional(),
  requestId: z.string().optional(),
  requestStatus: z
    .enum(["accepted", "queued", "running", "awaiting-input", "completed", "failed", "cancelled"])
    .optional(),
  exitCause: z.string().optional(),
  // "learning" marks reviews saved by the removed memory proposals feature; Activity hides them.
  triggerKind: z.enum(["manual", "routine", "scheduled", "learning"]).optional(),
  routineId: z.string().optional(),
  routineRevision: z.string().optional(),
  opening: replyPreview.extend({ id: z.string() }).optional(),
  routineReply: replyPreview.optional(),
  scheduledReply: replyPreview.optional(),
  reason: z.string().optional(),
});
export type AgentRun = z.infer<typeof runSchema>;

export async function loadRun(storage: ExtensionStorageApi, id: string) {
  const record = await storage.records.read(storage.records.id(runKey(id)));
  if (!record.exists || record.deleted) return null;
  return { record, run: runSchema.parse(record.value) };
}

export const wakeSchema = z.strictObject({
  agentId: z.string().min(1).max(100),
  attachments: taskFiles.optional(),
  key: z.string().trim().min(1).max(160),
  prompt: z
    .string()
    .max(64_000)
    .refine(
      (prompt) =>
        !!prompt.trim() &&
        !prompt.includes("\0") &&
        !/[\uD800-\uDFFF]/u.test(prompt) &&
        new TextEncoder().encode(prompt).byteLength <= 64 * 1024,
      "Enter a task of at most 64 KiB.",
    ),
  threadId: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});
export type WakeRequest = z.input<typeof wakeSchema>;

export function checkRepeatedWake(run: AgentRun, promptHash: string, { threadId, attachments }: WakeRequest) {
  if (
    run.promptHash !== promptHash ||
    run.threadId !== threadId ||
    JSON.stringify(run.attachments ?? []) !== JSON.stringify(attachments ?? [])
  ) {
    throw new Error("This wake key has already been used with a different task or thread.");
  }
}

export type RunTrigger =
  | { kind: "manual" }
  | { kind: "routine"; routineId: string; routineRevision: string }
  | { kind: "scheduled"; profileGeneration: string };

export function createRunIntent(
  projectId: string,
  agent: Agent & { harness: import("@pstdio/sdk/extensions").ExtensionHarnessInput },
  thread: AgentRun | undefined,
  trigger: RunTrigger,
  id: string,
  promptHash: string,
  { latest, prior }: { latest?: string; prior?: AgentRun },
): AgentRun {
  const reply = trigger.kind === "manual" ? thread : undefined;
  // The Activity index breaks timestamp ties by hash, which can reverse rapid replies.
  const earliest = reply ? Date.parse(latest ?? reply.createdAt) + 1 : 0;
  const model = thread ? thread.model : agent.harness.model;
  const harnessParams = thread ? thread.params : agent.harness.params;
  return {
    id,
    projectId,
    agentId: agent.id,
    createdAt: new Date(Math.max(Date.now(), earliest)).toISOString(),
    promptHash,
    harness: thread?.harness ?? agent.harness.harnessId,
    ...(thread ? { threadId: thread.id } : {}),
    ...(model ? { model } : {}),
    ...(harnessParams ? { params: harnessParams } : {}),
    workspaceId: thread?.workspaceId ?? agent.workspaceId,
    configRevision: thread?.configRevision ?? agent.configRevision,
    identityRevision: thread?.identityRevision ?? agent.identityRevision,
    memoryRevision: thread?.memoryRevision ?? agent.memoryRevision,
    status: "uncertain",
    sessionId: null,
    ...(reply?.sessionId ? { targetSessionId: reply.sessionId } : {}),
    ...(prior ? { previousRunId: prior.id } : {}),
    agentName: supervisorName,
    admissionKey: `agent-run:${id}`,
    deviceId: agent.deviceId,
    triggerKind: trigger.kind,
    ...(trigger.kind === "scheduled" ? { profileGeneration: trigger.profileGeneration } : {}),
    ...(trigger.kind === "routine" ? { routineId: trigger.routineId, routineRevision: trigger.routineRevision } : {}),
  };
}

const legacyTaskBoundary = "\n\n## Current task\n\n";
export const loadTask = async (storage: ExtensionStorageApi, saved: { record: StorageRecord; run: AgentRun }) => {
  const markdown = await readMarkdown(storage, saved.record.asset);
  if ((await hash(markdown)) === saved.run.promptHash) return markdown;
  // Older queued wakes saved one formatted payload. Recover the exact task only when its saved digest agrees.
  const divider = markdown.indexOf(legacyTaskBoundary);
  const task = divider < 0 ? "" : markdown.slice(divider + legacyTaskBoundary.length);
  if (task && (await hash(task)) === saved.run.promptHash) return task;
  const error = new Error("The original wake task could not be verified.");
  error.name = "SessionCreateRefused";
  throw error;
};

export function isMatchingRunReceipt(
  run: AgentRun,
  receipt: SessionSubmissionReceipt | null,
): receipt is SessionSubmissionReceipt {
  return Boolean(
    receipt &&
      receipt.key === run.admissionKey &&
      receipt.projectId === run.projectId &&
      receipt.deviceId === run.deviceId &&
      (!run.targetSessionId || receipt.sessionId === run.targetSessionId) &&
      (!run.sessionId || receipt.sessionId === run.sessionId) &&
      (!run.requestId || receipt.requestId === run.requestId),
  );
}
