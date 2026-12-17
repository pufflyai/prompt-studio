import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { changed } from "./events";
import { type LearningOwnerContext, requireLearningOwner } from "./learning-authority";
import {
  cancelLearning,
  policyRecord,
  readLearning,
  reviewExpired,
  reviewFile,
  updateReview,
} from "./learning-storage";
import { type MemoryOperation, planMemory, readMemory } from "./memory";
import { loadAgent, requireDevice, requireLocalProject } from "./profiles";
import { memoryKey, readMarkdown, requireSaved, StaleRevision, saveRecords, stageMarkdown } from "./storage";

export const sourceFileSchema = z.strictObject({
  messages: z
    .array(z.strictObject({ id: z.string(), text: z.string() }))
    .min(1)
    .max(256),
});
const candidateOperation = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("add"),
    entryId: z.string(),
    content: z.string(),
    sourceMessageIds: z.array(z.string()).min(1).max(4),
  }),
  z.strictObject({
    kind: z.literal("replace"),
    entryId: z.string(),
    content: z.string(),
    sourceMessageIds: z.array(z.string()).min(1).max(4),
  }),
  z.strictObject({
    kind: z.literal("remove"),
    entryId: z.string(),
    sourceMessageIds: z.array(z.string()).min(1).max(4),
  }),
]);
export const candidateSchema = z.strictObject({
  reason: z.string().min(1).max(2000),
  operations: z.array(candidateOperation).max(128),
});
const proposalFileSchema = sourceFileSchema.extend({
  candidate: candidateSchema,
  before: z.string(),
  after: z.string(),
});
const secretPattern =
  /-----BEGIN (?:[A-Z ]*PRIVATE KEY|OPENSSH PRIVATE KEY)-----|\b(?:sk-[a-zA-Z0-9_-]{20,}|xox[baprs]-[a-zA-Z0-9-]{10,})\b|\b(?:password|api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*\S+/i;

export async function publishCandidate(ctx: ExtensionContextBase, id: string, text: string) {
  if (new TextEncoder().encode(text).byteLength > 16 * 1024) throw new Error("Review output exceeded 16 KiB.");
  const saved = await reviewFile(ctx, id);
  if (saved.review.state !== "running") return saved.review;
  const sources = sourceFileSchema.parse(saved.file);
  const candidate = candidateSchema.parse(JSON.parse(text));
  if (secretPattern.test(JSON.stringify(candidate)))
    throw new Error("The proposed memory may contain a secret. Review the source manually.");
  if (!candidate.operations.length) return updateReview(ctx, saved, { state: "skipped", reason: candidate.reason });
  const sourceIds = new Set(sources.messages.map(({ id }) => id));
  const operations: MemoryOperation[] = candidate.operations.map((operation) => {
    if (operation.sourceMessageIds.some((sourceId) => !sourceIds.has(sourceId)))
      throw new Error("The candidate cites a different source request.");
    if (operation.kind === "remove") return { kind: operation.kind, entryId: operation.entryId };
    return {
      kind: operation.kind,
      entryId: operation.entryId,
      content: operation.content,
      provenance: operation.sourceMessageIds.map((messageId) => ({
        kind: "approved-learning",
        sessionId: saved.review.sourceSessionId,
        requestId: saved.review.sourceRequestId,
        messageId,
      })),
    };
  });
  const prepared = await planMemory(
    ctx.storage,
    saved.review.agentId,
    saved.review.memoryRevision,
    operations,
    "learning-proposal",
  );
  const asset = await stageMarkdown(
    ctx.storage,
    JSON.stringify({
      ...sources,
      candidate,
      before: (await readMemory(ctx.storage, saved.review.agentId, saved.review.memoryRevision)).markdown,
      after: prepared.result.markdown,
    }),
  );
  const { agent, agentRecord, policy, record: policySnapshot } = await policyRecord(ctx, saved.review.agentId);
  if (
    !policy.enabled ||
    policy.revision !== saved.review.policyRevision ||
    agent.configRevision !== saved.review.configRevision ||
    agent.identityRevision !== saved.review.identityRevision
  )
    return cancelLearning(ctx, id);
  if (reviewExpired(saved.review)) return cancelLearning(ctx, id);
  const review = {
    ...saved.review,
    state: "pending" as const,
    revision: crypto.randomUUID(),
    candidateRevision: prepared.metadata.revision,
  };
  const snapshotId = ctx.storage.records.id(memoryKey(review.candidateRevision));
  await saveRecords(ctx.storage, [
    { recordId: snapshotId, replace: { ...prepared.metadata, pendingLearning: true }, asset: prepared.asset },
  ]);
  const expired = reviewExpired(saved.review);
  const result = expired
    ? null
    : await ctx.storage.records.commitIfCurrent({
        operationId: crypto.randomUUID(),
        edits: [
          { recordId: saved.record.recordId, expectedRevision: saved.record.revision, replace: review, asset },
          {
            recordId: policySnapshot.recordId,
            expectedRevision: policySnapshot.revision,
            set: { "/revision": policy.revision },
          },
          {
            recordId: agentRecord.recordId,
            expectedRevision: agentRecord.revision,
            set: { "/configRevision": agent.configRevision },
          },
        ],
      });
  // A thrown error may hide a committed proposal. Only a confirmed refusal permits eager cleanup.
  if (!result) {
    const snapshot = await ctx.storage.records.read(snapshotId);
    await saveRecords(ctx.storage, [
      { recordId: snapshotId, expectedRevision: snapshot.revision, deleted: true, asset: null },
    ]);
    if (expired) return cancelLearning(ctx, id);
  }
  requireSaved(result);
  await changed(ctx, review.agentId);
  return review;
}

export async function showProposal(ctx: ExtensionContextBase, id: string) {
  const saved = await reviewFile(ctx, id);
  return { ...saved.review, ...proposalFileSchema.parse(saved.file) };
}

async function requireFreshProposal(ctx: ExtensionContextBase, saved: Awaited<ReturnType<typeof readLearning>>) {
  const created = Date.parse(saved.review.createdAt);
  if (Number.isFinite(created) && Date.now() - created < 30 * 86400000) return;
  await updateReview(ctx, saved, {
    state: "expired",
    reason: "This proposal expired after 30 days. Request a new reflection.",
  });
  throw new Error("This proposal expired after 30 days. Request a new reflection.");
}

export async function decideLearning(
  ctx: LearningOwnerContext,
  input: {
    proposalId: string;
    expectedRevision: string;
    expectedMemoryRevision: string;
    decision: "approve" | "reject";
  },
) {
  requireLearningOwner(ctx);
  const saved = await readLearning(ctx, input.proposalId);
  const { agent, record: profile } = await loadAgent(ctx.storage, saved.review.agentId);
  await requireLocalProject(ctx);
  await requireDevice(ctx, agent);
  if (
    saved.review.state !== "pending" ||
    saved.review.revision !== input.expectedRevision ||
    saved.review.memoryRevision !== input.expectedMemoryRevision
  )
    throw new StaleRevision();
  if (input.decision === "reject") {
    const review = { ...saved.review, state: "rejected" as const, revision: crypto.randomUUID() };
    requireSaved(
      await ctx.storage.records.commitIfCurrent({
        operationId: crypto.randomUUID(),
        edits: [{ recordId: saved.record.recordId, expectedRevision: saved.record.revision, replace: review }],
      }),
    );
    await changed(ctx, agent.id);
    return review;
  }
  await requireFreshProposal(ctx, saved);
  const { policy, record, enabledForApproval } = await policyRecord(ctx, agent.id);
  if (!enabledForApproval || policy.revision !== saved.review.policyRevision)
    throw new Error("Learning is disabled or its policy changed. Reject this proposal and request a new review.");
  if (agent.memoryRevision !== input.expectedMemoryRevision) throw new StaleRevision();
  const snapshot = await ctx.storage.records.read(
    ctx.storage.records.id(memoryKey(z.string().parse(saved.review.candidateRevision))),
  );
  if (!snapshot.exists || snapshot.deleted) throw new Error("The proposed memory snapshot is unavailable.");
  const metadata = z
    .object({
      agentId: z.literal(agent.id),
      pendingLearning: z.literal(true),
      used: z.number().max(2200),
      previousRevision: z.literal(agent.memoryRevision),
    })
    .parse(snapshot.value);
  const markdown = await readMarkdown(ctx.storage, snapshot.asset);
  if (Array.from(markdown).length !== metadata.used || metadata.used > 2200)
    throw new Error("The proposed memory exceeds its capacity.");
  const review = {
    ...saved.review,
    state: "applied" as const,
    appliedRevision: z.string().parse(saved.review.candidateRevision),
    revision: crypto.randomUUID(),
  };
  await requireLocalProject(ctx);
  await requireDevice(ctx, agent);
  await requireFreshProposal(ctx, saved);
  requireSaved(
    await ctx.storage.records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: profile.recordId,
          expectedRevision: profile.revision,
          set: { "/memoryRevision": saved.review.candidateRevision! },
        },
        { recordId: record.recordId, expectedRevision: record.revision, set: { "/revision": policy.revision } },
        { recordId: saved.record.recordId, expectedRevision: saved.record.revision, replace: review },
        { recordId: snapshot.recordId, expectedRevision: snapshot.revision, set: { "/pendingLearning": false } },
      ],
    }),
  );
  await changed(ctx, agent.id);
  return review;
}
