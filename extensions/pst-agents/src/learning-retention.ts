import type { ExtensionContextBase, StoragePredicate } from "@pstdio/sdk/extensions";
import { agentIndex, memoryIndex } from "./indexes";
import { cancelLearning, learningIndex, readLearning, updateReview } from "./learning-storage";
import { requireLocalProject } from "./profiles";
import { requireSaved } from "./storage";

export async function collectLearning(ctx: ExtensionContextBase) {
  await requireLocalProject(ctx);
  const { deviceId } = await ctx.workspaces.getCapacity();
  // Join canonical profile ownership before the bounded selection, including old
  // unapproved snapshots that have no copied device metadata of their own.
  const ownedAgent: StoragePredicate = {
    exists: {
      index: agentIndex.name,
      on: [{ sourceField: "agentId", relatedField: "id" }],
      where: { field: "deviceId", op: "eq", value: deviceId },
    },
  };
  const now = Date.now();
  const before = (days: number) => new Date(now - days * 86400000).toISOString();
  const expired = await ctx.storage.records.query({
    index: learningIndex.name,
    where: {
      all: [
        ownedAgent,
        { field: "state", op: "eq", value: "pending" },
        { field: "createdAt", op: "lt", value: before(30) },
      ],
    },
    limit: 50,
    fields: ["id"],
  });
  for (const row of expired.records) {
    const saved = await readLearning(ctx, String(row.fields.id));
    if (saved.review.state !== "pending" || saved.review.createdAt >= before(30)) continue;
    await updateReview(ctx, saved, {
      state: "expired",
      reason: "This proposal expired after 30 days. Request a new reflection.",
    });
  }
  const abandoned = await ctx.storage.records.query({
    index: learningIndex.name,
    where: {
      all: [
        ownedAgent,
        { field: "state", op: "eq", value: "admitting" },
        { field: "createdAt", op: "lt", value: new Date(Date.now() - 600000).toISOString() },
      ],
    },
    limit: 50,
    fields: ["id"],
  });
  for (const row of abandoned.records) await cancelLearning(ctx, String(row.fields.id));
  const old = await ctx.storage.records.query({
    index: learningIndex.name,
    where: {
      all: [
        ownedAgent,
        { field: "state", op: "in", value: ["applied", "rejected", "failed", "cancelled", "skipped", "expired"] },
        { field: "createdAt", op: "lt", value: before(90) },
      ],
    },
    limit: 50,
    fields: ["id"],
  });
  for (const row of old.records) {
    const saved = await readLearning(ctx, String(row.fields.id));
    if (saved.review.cancellationPending) continue;
    requireSaved(
      await ctx.storage.records.commitIfCurrent({
        operationId: crypto.randomUUID(),
        edits: [
          { recordId: saved.record.recordId, expectedRevision: saved.record.revision, deleted: true, asset: null },
        ],
      }),
    );
  }
  const snapshots = await ctx.storage.records.query({
    index: memoryIndex.name,
    where: {
      all: [
        ownedAgent,
        { field: "visible", op: "eq", value: false },
        { field: "createdAt", op: "lt", value: before(30) },
      ],
    },
    limit: 50,
    fields: [],
  });
  for (const row of snapshots.records) {
    const snapshot = await ctx.storage.records.read(row.recordId);
    const metadata = snapshot.value as { pendingLearning?: boolean; createdAt?: string };
    if (
      !snapshot.exists ||
      snapshot.deleted ||
      metadata.pendingLearning !== true ||
      !metadata.createdAt ||
      metadata.createdAt >= before(30)
    )
      continue;
    requireSaved(
      await ctx.storage.records.commitIfCurrent({
        operationId: crypto.randomUUID(),
        edits: [{ recordId: snapshot.recordId, expectedRevision: snapshot.revision, deleted: true, asset: null }],
      }),
    );
  }
}
