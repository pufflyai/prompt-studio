import {
  defineHook,
  type ExtensionContextBase,
  projectEvents,
  type StorageQueryRecord,
  type StorageRecordIndex,
} from "@pstdio/sdk/extensions";
import { preparePlannerIndexes } from "./storage-indexes";
import { ticketRecords } from "./ticket-records";

// One-time move of attempt-era and Auto Build records: each ticket keeps a summary comment, then the records go.
interface LegacyAttempt {
  workspaceShorthand?: string;
  workspaceId?: string;
  revisions?: {
    revision?: number;
    baseSha?: string;
    headSha?: string;
    reviews?: { verdict?: string | null; state?: string; reviewedHeadSha?: string }[];
  }[];
}

const legacyCollections = [
  "planner-attempts",
  "planner-attempts-v1-backup",
  "planner-attempt-events",
  "planner-review-threads",
  "planner-review-comments",
  "planner-attempt-selections",
  "planner-review-launch-claims",
  "planner-merge-completions",
];
const legacyIndex = (collection: string) => `legacy:${collection}`;

// Auto Build kept its dispatches and pull request notifications in per-supervisor scopes.
const autoBuildScopeIndex = "legacy:auto-build-supervisor";
const legacyAutoBuildKeys = ["auto-build", "auto-build-supervisor"];

export const legacyAttemptIndexes: StorageRecordIndex[] = [
  ...legacyCollections.map((collection) => ({
    name: legacyIndex(collection),
    collection,
    fields: {
      ticketId: { path: ["ticketId"], type: "string" as const },
      value: { path: [], type: "object" as const },
    },
    ...(collection === "planner-attempts" ? { equality: ["ticketId"] } : {}),
  })),
  {
    name: autoBuildScopeIndex,
    prefix: '["auto-build-supervisor",',
    fields: { key: { path: [], type: "string", derive: { kind: "collectionKey" } } },
  },
];

const summaryLine = (attempt: LegacyAttempt) => {
  const name = attempt.workspaceShorthand ?? attempt.workspaceId ?? "workspace";
  const revisions = attempt.revisions ?? [];
  const last = revisions.at(-1);
  if (!last) return `${name} no submitted revision`;
  const verdict = last.reviews?.findLast(
    (review) =>
      review.verdict &&
      review.state !== "dismissed" &&
      (!review.reviewedHeadSha || review.reviewedHeadSha === last.headSha),
  )?.verdict;
  return `${name} revision ${last.revision ?? revisions.length}, base ${last.baseSha ?? "unknown"}, head ${last.headSha ?? "unknown"}, review ${verdict ?? "none"}`;
};

type MigrationContext = Pick<ExtensionContextBase, "storage" | "resources" | "activity" | "extensionId" | "projectId">;

const progressScope = { type: "planner-migration", id: "attempts" };

// The key carries a hash of the summary: a rerun with the same attempts republishes the same entry,
// while an attempt synced in from an older device publishes a new entry instead of reusing the key.
const publishSummary = async (ctx: MigrationContext, ticketId: string, lines: string[]) => {
  if (!(await ticketRecords(ctx.storage).get(ticketId))) return;
  if (!(await ctx.resources.identity({ kind: "ticket", id: ticketId }))) {
    throw new Error(
      `Ticket ${ticketId} is still syncing. Its attempts will be migrated once the ticket number arrives.`,
    );
  }
  const body = `kept earlier implementation attempts: ${lines.join("; ")}`;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body)));
  const hash = [...digest.slice(0, 6)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  await ctx.activity.publish(
    { type: "ticket", id: ticketId, extensionId: ctx.extensionId, projectId: ctx.projectId },
    { key: `migration:attempts:${ticketId}:${hash}`, kind: "change", body },
  );
};

const attemptIndex = legacyIndex("planner-attempts");
type SummarizedAttempt = Pick<StorageQueryRecord, "recordId" | "revision">;
type MigrationProgress = MigrationContext["storage"];

const readTicketAttempts = async (ctx: MigrationContext, ticketId: string) => {
  const records: (SummarizedAttempt & { line: string })[] = [];
  let cursor: string | undefined;
  do {
    const page = await ctx.storage.records.query({
      index: attemptIndex,
      where: { field: "ticketId", op: "eq", value: ticketId },
      fields: ["value"],
      limit: 100,
      cursor,
    });
    for (const { recordId, revision, fields } of page.records)
      records.push({ recordId, revision, line: summaryLine(fields.value as LegacyAttempt) });
    cursor = page.cursor ?? undefined;
  } while (cursor);
  return records;
};

const deleteSummarizedAttempts = async (ctx: MigrationContext, summarized: SummarizedAttempt[]) => {
  for (let offset = 0; offset < summarized.length; offset += 100) {
    const page = summarized.slice(offset, offset + 100);
    const current = await Promise.all(page.map(({ recordId }) => ctx.storage.records.read(recordId)));
    const edits = page.flatMap(({ recordId, revision }, index) =>
      current[index]?.revision === revision ? [{ recordId, expectedRevision: revision, deleted: true }] : [],
    );
    if (!edits.length) continue;
    const saved = await ctx.storage.records.commitIfCurrent({ operationId: crypto.randomUUID(), edits });
    if (saved?.state === "refused" || saved?.state === "needs-attention") {
      throw new Error(saved.reason ?? "Could not remove summarized attempts.");
    }
  }
};

// Journal only versions covered by a published summary. A crash can resume deletion
// without rebuilding a partial summary. New or changed records receive their own summary.
const migrateLegacyAttempts = async (ctx: MigrationContext, progress: MigrationProgress) => {
  const checkpointId = progress.records.id("summarized-attempts");
  while (true) {
    const checkpoint = await progress.records.read(checkpointId);
    if (checkpoint.exists && !checkpoint.deleted) {
      await deleteSummarizedAttempts(ctx, checkpoint.value as unknown as SummarizedAttempt[]);
      await progress.records.commit({
        operationId: crypto.randomUUID(),
        edits: [{ recordId: checkpointId, deleted: true }],
      });
    }
    const { records } = await ctx.storage.records.query({
      index: attemptIndex,
      where: { field: "ticketId", op: "notEmpty" },
      fields: ["ticketId"],
      limit: 1,
    });
    const ticketId = records[0]?.fields.ticketId;
    if (typeof ticketId !== "string") return;
    const attempts = await readTicketAttempts(ctx, ticketId);
    if (!attempts.length) continue;
    await publishSummary(
      ctx,
      ticketId,
      attempts.map(({ line }) => line),
    );
    await progress.records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: checkpointId,
          replace: attempts.map(({ recordId, revision }) => ({ recordId, revision })),
          deleted: false,
        },
      ],
    });
  }
};

const deletePage = async (ctx: MigrationContext, index: string) => {
  const page = await ctx.storage.records.query({ index, fields: [], limit: 100 });
  if (!page.records.length) return false;
  await ctx.storage.records.commit({
    operationId: crypto.randomUUID(),
    edits: page.records.map(({ recordId }) => ({ recordId, deleted: true })),
  });
  return true;
};

const legacyIndexes = [...legacyCollections.slice(1).map(legacyIndex), autoBuildScopeIndex];

export const migrateAttempts = async (ctx: MigrationContext) => {
  if (!(await ctx.storage.canMigrate())) return;
  // Planner's own storage upgrade must finish first; it cannot run inside another migration.
  await preparePlannerIndexes(ctx.storage);
  const progress = ctx.storage.scope(progressScope);
  await progress.migrate(1, async () => {
    await migrateLegacyAttempts(ctx, progress);
    // Remove unowned attempt records without touching any valid rows that synced in late.
    let records: StorageQueryRecord[];
    do {
      ({ records } = await ctx.storage.records.query({
        index: attemptIndex,
        where: { field: "ticketId", op: "empty" },
        fields: [],
        limit: 100,
      }));
      if (records.length) await deleteSummarizedAttempts(ctx, records);
    } while (records.length);
    for (const index of legacyIndexes) while (await deletePage(ctx, index));
    for (const key of legacyAutoBuildKeys)
      if ((await ctx.storage.get(key)) !== undefined) await ctx.storage.delete(key);
  });
};

export const migrateAttemptsHook = defineHook({
  id: "migrate-attempts",
  event: projectEvents.opened,
  run: (ctx) => migrateAttempts(ctx),
});
