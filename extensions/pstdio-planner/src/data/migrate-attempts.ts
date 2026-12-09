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
  if (!last) return `- ${name}: no submitted revision`;
  const verdict = revisions.flatMap((revision) => revision.reviews ?? []).findLast((review) => review.verdict)?.verdict;
  return `- ${name}: revision ${last.revision ?? revisions.length}, base \`${last.baseSha ?? "unknown"}\`, head \`${last.headSha ?? "unknown"}\`, review ${verdict ?? "none"}`;
};

type MigrationContext = Pick<ExtensionContextBase, "storage" | "resources" | "activity" | "extensionId" | "projectId">;

const migrateTicket = async (ctx: MigrationContext, ticketId: string) => {
  const page = await ctx.storage.records.query({
    index: legacyIndex("planner-attempts"),
    where: { field: "ticketId", op: "eq", value: ticketId },
    fields: ["value"],
    limit: 100,
  });
  if (await findStoredTicket(ctx, ticketId))
    await ctx.activity.publish(
      { type: "ticket", id: ticketId, extensionId: ctx.extensionId, projectId: ctx.projectId },
      {
        key: `migration:attempts:${ticketId}`,
        kind: "comment",
        body: [
          "Earlier implementation attempts, kept as a summary when Planner moved hand-ins and reviews to Activity:",
          ...page.records.map(({ fields }) => summaryLine(fields.value as LegacyAttempt)),
        ].join("\n"),
      },
    );
  await ctx.storage.records.commit({
    operationId: crypto.randomUUID(),
    edits: page.records.map(({ recordId }) => ({ recordId, deleted: true })),
  });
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
  await preparePlannerIndexes(ctx.storage);
  for (;;) {
    const next = await ctx.storage.records.query({
      index: legacyIndex("planner-attempts"),
      where: { field: "ticketId", op: "notEmpty" },
      fields: ["ticketId"],
      limit: 1,
    });
    const ticketId = next.records[0]?.fields.ticketId;
    if (typeof ticketId !== "string") break;
    await migrateTicket(ctx, ticketId);
  }
  for (const index of [...legacyCollections.map(legacyIndex), autoBuildScopeIndex])
    while (await deletePage(ctx, index));
  for (const key of legacyAutoBuildKeys) await ctx.storage.delete(key);
};

export const migrateAttemptsHook = defineHook({
  id: "migrate-attempts",
  event: projectEvents.opened,
  run: (ctx) => migrateAttempts(ctx),
});
