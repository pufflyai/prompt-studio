import { defineHook, type ExtensionContextBase, projectEvents, type StorageRecordIndex } from "@pstdio/sdk/extensions";
import { findStoredTicket } from "./resolve";
import { preparePlannerIndexes } from "./storage-indexes";

// One-time move of attempt-era and Auto Build records: each ticket keeps a summary comment, then the records go.
interface LegacyAttempt {
  workspaceShorthand?: string;
  workspaceId?: string;
  revisions?: {
    revision?: number;
    baseSha?: string;
    headSha?: string;
    reviews?: { verdict?: string | null }[];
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
  const verdict = revisions.flatMap((revision) => revision.reviews ?? []).findLast((review) => review.verdict)?.verdict;
  return `${name} revision ${last.revision ?? revisions.length}, base ${last.baseSha ?? "unknown"}, head ${last.headSha ?? "unknown"}, review ${verdict ?? "none"}`;
};

type MigrationContext = Pick<ExtensionContextBase, "storage" | "resources" | "activity" | "extensionId" | "projectId">;

const progressScope = { type: "planner-migration", id: "attempts" };

const publishSummary = async (ctx: MigrationContext, ticketId: string, lines: string[]) => {
  if (!(await findStoredTicket(ctx, ticketId))) return;
  await ctx.activity.publish(
    { type: "ticket", id: ticketId, extensionId: ctx.extensionId, projectId: ctx.projectId },
    {
      key: `migration:attempts:${ticketId}`,
      kind: "change",
      body: `kept earlier implementation attempts: ${lines.join("; ")}`,
    },
  );
};

const readTicketAttempts = async (ctx: MigrationContext, ticketId: string) => {
  const lines: string[] = [];
  const recordIds: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await ctx.storage.records.query({
      index: legacyIndex("planner-attempts"),
      where: { field: "ticketId", op: "eq", value: ticketId },
      fields: ["value"],
      limit: 100,
      cursor,
    });
    for (const { recordId, fields } of page.records) {
      recordIds.push(recordId);
      lines.push(summaryLine(fields.value as LegacyAttempt));
    }
    cursor = page.cursor ?? undefined;
  } while (cursor);
  return { lines, recordIds };
};

const deleteRecords = async (ctx: MigrationContext, recordIds: string[]) => {
  for (let offset = 0; offset < recordIds.length; offset += 100)
    await ctx.storage.records.commit({
      operationId: crypto.randomUUID(),
      edits: recordIds.slice(offset, offset + 100).map((recordId) => ({ recordId, deleted: true })),
    });
};

// One ticket at a time: publish its complete summary, note it, then delete its attempts. A failed
// publish stops the migration with the ticket's attempts intact, and the next open republishes the
// same summary. If deletion is interrupted, the note keeps the shorter remainder from being
// published under the same key. Deleted tickets cannot hold a summary, so they are skipped.
const migrateTicketAttempts = async (ctx: MigrationContext) => {
  const progress = ctx.storage.scope(progressScope).records;
  const published = progress.id("published-ticket");
  for (;;) {
    const next = await ctx.storage.records.query({
      index: legacyIndex("planner-attempts"),
      where: { field: "ticketId", op: "notEmpty" },
      fields: ["ticketId"],
      limit: 1,
    });
    const ticketId = next.records[0]?.fields.ticketId;
    if (typeof ticketId !== "string") return;
    const { lines, recordIds } = await readTicketAttempts(ctx, ticketId);
    const note = await progress.read(published);
    if (!note.exists || note.deleted || note.value !== ticketId) {
      await publishSummary(ctx, ticketId, lines);
      await progress.commit({
        operationId: crypto.randomUUID(),
        edits: [{ recordId: published, replace: ticketId, deleted: false }],
      });
    }
    await deleteRecords(ctx, recordIds);
  }
};

const deletePage = async (ctx: MigrationContext, index: string) => {
  const page = await ctx.storage.records.query({ index, fields: [], limit: 100 });
  if (!page.records.length) return false;
  await deleteRecords(
    ctx,
    page.records.map(({ recordId }) => recordId),
  );
  return true;
};

export const migrateAttempts = async (ctx: MigrationContext) => {
  if (!(await ctx.storage.canMigrate())) return;
  // Planner's own storage upgrade must finish first; it cannot run inside another migration.
  await preparePlannerIndexes(ctx.storage);
  await ctx.storage.scope(progressScope).migrate(1, async () => {
    await migrateTicketAttempts(ctx);
    for (const index of [...legacyCollections.map(legacyIndex), autoBuildScopeIndex])
      while (await deletePage(ctx, index));
    for (const key of legacyAutoBuildKeys) await ctx.storage.delete(key);
  });
};

export const migrateAttemptsHook = defineHook({
  id: "migrate-attempts",
  event: projectEvents.opened,
  run: (ctx) => migrateAttempts(ctx),
});
