import type { ExtensionContextBase, SessionSubmissionReceipt, StorageRecordIndex } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { changed } from "./events";
import { type LearningOwnerContext, requireLearningOwner } from "./learning-authority";
import { loadAgent, requireDevice, requireLocalProject } from "./profiles";
import { readMarkdown, requireRecord, requireSaved, StaleRevision, saveRecords } from "./storage";

export const learningKind = "agent-learning";
export const reviewKey = (id: string) => `learning:${id}`;
export const policyKey = (id: string) => `learning-policy:${id}`;
export const policySchema = z.object({
  agentId: z.string(),
  revision: z.string(),
  enabled: z.boolean(),
  maxReviewsPerDay: z.number().int().min(1).max(10),
  day: z.string(),
  used: z.number().int().nonnegative(),
  sessionConfigRevision: z.string().optional(),
});
export const reviewSchema = z.object({
  id: z.string(),
  agentId: z.string(),
  revision: z.string(),
  policyRevision: z.string(),
  createdAt: z.string(),
  sourceRunId: z.string(),
  sourceSessionId: z.string(),
  sourceRequestId: z.string(),
  deviceId: z.string(),
  configRevision: z.string(),
  identityRevision: z.string(),
  memoryRevision: z.string(),
  sourceMemoryRevision: z.string(),
  mode: z.enum(["automatic", "reflect"]),
  key: z.string(),
  state: z.enum([
    "admitting",
    "queued",
    "running",
    "pending",
    "applied",
    "rejected",
    "failed",
    "cancelling",
    "cancelled",
    "skipped",
    "expired",
  ]),
  reason: z.string().optional(),
  cancellationPending: z.boolean().optional(),
  reviewSessionId: z.string().optional(),
  reviewRequestId: z.string().optional(),
  candidateRevision: z.string().optional(),
  appliedRevision: z.string().optional(),
});
export type LearningReview = z.infer<typeof reviewSchema>;
export const reviewExpired = (review: LearningReview) => Date.now() - Date.parse(review.createdAt) >= 600_000;

export const learningIndex = {
  name: "agent-learning",
  keyPrefix: "learning:",
  fields: {
    id: { path: ["id"], type: "string" },
    agentId: { path: ["agentId"], type: "string" },
    policyRevision: { path: ["policyRevision"], type: "string" },
    createdAt: { path: ["createdAt"], type: "string" },
    mode: { path: ["mode"], type: "string" },
    cancellationPending: { path: ["cancellationPending"], type: "boolean" },
    state: { path: ["state"], type: "string" },
  },
  equality: ["agentId", "policyRevision", "state", "cancellationPending"],
  orderBy: [
    { field: "createdAt", direction: "desc" },
    { field: "id", direction: "desc" },
  ],
} satisfies StorageRecordIndex;

// Learning stages excerpts from private sessions. It stays local even when
// the same Supervisor accepts Slack requests in a synced project.
export async function learningAvailable(ctx: ExtensionContextBase) {
  return (await ctx.account.projectSyncStatus().catch(() => undefined))?.state === "local";
}

export async function policyRecord(ctx: ExtensionContextBase, agentId: string) {
  await requireLocalProject(ctx);
  return devicePolicy(ctx, agentId);
}

async function devicePolicy(ctx: ExtensionContextBase, agentId: string) {
  const { agent, record: agentRecord } = await loadAgent(ctx.storage, agentId);
  await requireDevice(ctx, agent);
  const record = await ctx.storage.records.read(ctx.storage.records.id(policyKey(agentId)));
  const policy: z.infer<typeof policySchema> =
    record.exists && !record.deleted
      ? policySchema.parse(record.value)
      : {
          agentId,
          revision: "off",
          enabled: false,
          maxReviewsPerDay: 10,
          day: "",
          used: 0,
        };
  // Consent for a previous executor or earlier Supervisor configuration does not authorize ordinary sessions.
  return {
    agent,
    agentRecord,
    record,
    enabledForApproval: policy.enabled,
    policy: { ...policy, enabled: policy.enabled && policy.sessionConfigRevision === agent.configRevision },
  };
}
export async function readPolicy(ctx: ExtensionContextBase, agentId: string) {
  const { agent, policy } = await devicePolicy(ctx, agentId);
  const available = await learningAvailable(ctx);
  return { ...policy, configRevision: agent.configRevision, available, enabled: available && policy.enabled };
}
export async function readLearning(ctx: ExtensionContextBase, id: string) {
  const record = requireRecord(
    await ctx.storage.records.read(ctx.storage.records.id(reviewKey(id))),
    "Learning review not found.",
  );
  const review = reviewSchema.parse(record.value);
  await policyRecord(ctx, review.agentId);
  return { review, record };
}
export async function reviewFile(ctx: ExtensionContextBase, id: string) {
  const saved = await readLearning(ctx, id);
  return { ...saved, file: JSON.parse(await readMarkdown(ctx.storage, saved.record.asset)) as unknown };
}
export async function updateReview(
  ctx: ExtensionContextBase,
  saved: Awaited<ReturnType<typeof readLearning>>,
  updates: Partial<LearningReview>,
) {
  const review = { ...saved.review, ...updates, revision: crypto.randomUUID() };
  requireSaved(
    await ctx.storage.records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: saved.record.recordId,
          expectedRevision: saved.record.revision,
          replace: review,
        },
      ],
    }),
  );
  await changed(ctx, review.agentId);
  return review;
}
export async function cancelLearning(ctx: ExtensionContextBase, id: string) {
  const saved = await readLearning(ctx, id);
  if (!["admitting", "queued", "running", "cancelling", "cancelled"].includes(saved.review.state)) return saved.review;
  if (saved.review.state === "cancelled" && !saved.review.cancellationPending) return saved.review;
  // This invalidates the review before any later submission or memory publication.
  // An ordinary session may already have a different request running on it.
  return updateReview(ctx, saved, {
    state: "cancelled",
    cancellationPending: false,
    reason: "The learning review was cancelled.",
  });
}

export function checkReviewReceipt(
  ctx: ExtensionContextBase,
  review: LearningReview,
  receipt: SessionSubmissionReceipt,
) {
  if (
    receipt.projectId !== ctx.projectId ||
    receipt.deviceId !== review.deviceId ||
    receipt.key !== reviewKey(review.id) ||
    receipt.sessionId === review.sourceSessionId ||
    (review.reviewSessionId && review.reviewSessionId !== receipt.sessionId) ||
    (review.reviewRequestId && review.reviewRequestId !== receipt.requestId)
  )
    throw new Error("The review receipt belongs to a different project, device or request.");
}

export async function configureLearning(
  ctx: LearningOwnerContext,
  input: {
    agentId: string;
    expectedRevision: string;
    expectedConfigRevision: string;
    enabled: boolean;
    maxReviewsPerDay: number;
  },
) {
  requireLearningOwner(ctx);
  const { agent, record, policy, agentRecord } = await policyRecord(ctx, input.agentId);
  if (input.expectedRevision !== policy.revision || input.expectedConfigRevision !== agent.configRevision)
    throw new StaleRevision();
  const { sessionConfigRevision: _previous, ...preserved } = policy;
  const updated = policySchema.parse({
    ...preserved,
    enabled: input.enabled,
    maxReviewsPerDay: input.maxReviewsPerDay,
    ...(input.enabled ? { sessionConfigRevision: agent.configRevision } : {}),
    revision: crypto.randomUUID(),
  });
  // The host checks the Agent record revision inside its admission transaction.
  // Fence policy changes before asynchronous cancellation without changing ordinary snapshots.
  await saveRecords(ctx.storage, [
    { recordId: record.recordId, expectedRevision: record.revision, deleted: false, replace: updated },
    {
      recordId: agentRecord.recordId,
      expectedRevision: agentRecord.revision,
      set: { "/learningPolicyRevision": updated.revision },
    },
  ]);
  const page = await ctx.storage.records.query({
    index: learningIndex.name,
    where: {
      all: [
        { field: "agentId", op: "eq", value: input.agentId },
        { field: "policyRevision", op: "eq", value: policy.revision },
        { field: "state", op: "in", value: ["admitting", "queued", "running"] },
      ],
    },
    limit: 50,
    fields: ["id"],
  });
  for (const row of page.records) {
    try {
      await cancelLearning(ctx, String(row.fields.id));
    } catch {
      /* The dispatcher retries reviews under the superseded policy. */
    }
  }
  await changed(ctx, input.agentId);
  return { ...updated, configRevision: agent.configRevision, available: true };
}

export async function saveLearningAdmission(
  ctx: ExtensionContextBase,
  record: Awaited<ReturnType<ExtensionContextBase["storage"]["records"]["read"]>>,
  review: LearningReview,
) {
  // Recheck the profile after capability discovery. A profile change can win
  // without a competing review, so retry that case against the new revision.
  for (let attempt = 0; attempt < 3; attempt++) {
    const { agent, record: owner } = await loadAgent(ctx.storage, review.agentId);
    await requireLocalProject(ctx);
    await requireDevice(ctx, agent);
    if (agent.configRevision !== review.configRevision) throw new StaleRevision();
    try {
      await saveRecords(ctx.storage, [
        { recordId: owner.recordId, expectedRevision: owner.revision, set: { "/enabled": agent.enabled } },
        { recordId: record.recordId, expectedRevision: record.revision, replace: review },
      ]);
      return review;
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
      const current = await ctx.storage.records.read(record.recordId);
      if (current.exists && !current.deleted) return reviewSchema.parse(current.value);
      if (current.deleted) throw error;
    }
  }
  throw new StaleRevision();
}
