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
    ...(collection === "planner-attempts" ? { orderBy: [{ field: "ticketId", direction: "asc" as const }] } : {}),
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
  if (!last) return `- ${name}: no submitted revision`;
  const verdict = revisions.flatMap((revision) => revision.reviews ?? []).findLast((review) => review.verdict)?.verdict;
  return `- ${name}: revision ${last.revision ?? revisions.length}, base \`${last.baseSha ?? "unknown"}\`, head \`${last.headSha ?? "unknown"}\`, review ${verdict ?? "none"}`;
};

type MigrationContext = Pick<
  ExtensionContextBase,
  "storage" | "resources" | "activity" | "extensionId" | "projectId" | "logger"
>;

// A failed summary is logged and skipped so one ticket cannot hold back the rest of the move.
const publishSummary = async (ctx: MigrationContext, ticketId: string, lines: string[]) => {
  try {
    if (!(await findStoredTicket(ctx, ticketId))) return;
    await ctx.activity.publish(
      { type: "ticket", id: ticketId, extensionId: ctx.extensionId, projectId: ctx.projectId },
      {
        key: `migration:attempts:${ticketId}`,
        kind: "comment",
        body: [
          "Earlier implementation attempts, kept as a summary when Planner moved hand-ins and reviews to Activity:",
          ...lines,
        ].join("\n"),
      },
    );
  } catch (error) {
    ctx.logger.warn("Could not keep a ticket's earlier attempts as an Activity summary", {
      ticketId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

// Attempts arrive ordered by ticket, so each summary is complete before it is published.
const summarizeAttempts = async (ctx: MigrationContext) => {
  let current: { ticketId: string; lines: string[] } | undefined;
  let cursor: string | undefined;
  do {
    const page = await ctx.storage.records.query({
      index: legacyIndex("planner-attempts"),
      where: { field: "ticketId", op: "notEmpty" },
      fields: ["ticketId", "value"],
      limit: 100,
      cursor,
    });
    for (const { fields } of page.records) {
      const ticketId = fields.ticketId as string;
      if (current?.ticketId !== ticketId) {
        if (current) await publishSummary(ctx, current.ticketId, current.lines);
        current = { ticketId, lines: [] };
      }
      current.lines.push(summaryLine(fields.value as LegacyAttempt));
    }
    cursor = page.cursor ?? undefined;
  } while (cursor);
  if (current) await publishSummary(ctx, current.ticketId, current.lines);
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

export const migrateAttempts = async (ctx: MigrationContext) => {
  if (!(await ctx.storage.canMigrate())) return;
  // Planner's own storage upgrade must finish first; it cannot run inside another migration.
  await preparePlannerIndexes(ctx.storage);
  await ctx.storage.scope({ type: "planner-migration", id: "attempts" }).migrate(1, async () => {
    await summarizeAttempts(ctx);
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
