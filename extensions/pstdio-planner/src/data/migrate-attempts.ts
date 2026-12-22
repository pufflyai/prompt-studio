import { projectRecordId } from "@pstdio/sdk/data";
import {
  accountEvents,
  defineHook,
  type ExtensionContextBase,
  projectEvents,
  type RecordEdit,
  type Records,
  type RecordView,
} from "@pstdio/sdk/extensions";
import { attemptPage, legacyCollections } from "./attempt-model";
import { isDeletedTicket, ticketRecords } from "./ticket-records";
import { withQueuedWriteGuard } from "./write-guard";

// Retire attempt-era and Auto Build records after preserving each ticket's summary in Activity.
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

// The key carries a hash of the summary: a rerun with the same attempts republishes the same entry,
// while an attempt synced in from an older device publishes a new entry instead of reusing the key.
const publishSummary = async (ctx: MigrationContext, ticketId: string, lines: string[]) => {
  if (!(await ticketRecords(ctx.storage).get(ticketId))) return isDeletedTicket(ctx.storage, ticketId);
  if (!(await ctx.resources.identity({ kind: "ticket", id: ticketId }))) return false;
  const body = `kept earlier implementation attempts: ${lines.join("; ")}`;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body)));
  const hash = [...digest.slice(0, 6)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  await ctx.activity.publish(
    { type: "ticket", id: ticketId, extensionId: ctx.extensionId, projectId: ctx.projectId },
    { key: `migration:attempts:${ticketId}:${hash}`, kind: "change", body },
  );
  return true;
};

const attemptsKind = "planner-attempts";
const checkpointKind = "attempt-checkpoint";

const signature = async (row: RecordView) => {
  const data = JSON.stringify(row.value);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
};
const readTicketAttempts = async (records: Records, ticketId: string) => {
  const rows: RecordView[] = [];
  let after: string | undefined;
  do {
    const page = await records.query({ kind: attemptsKind, where: { "/value/ticketId": ticketId }, limit: 100, after });
    rows.push(...page.rows);
    after = page.next ?? undefined;
  } while (after);
  return rows;
};
const drop = ({ id, kind }: RecordView): RecordEdit => ({ id, kind, delete: true });
const save = async (records: Records, edits: RecordEdit[], observed?: string) => {
  const result = await records.commit({ operationId: records.ids.create(), edits, conditional: true, observed });
  if (result.state === "refused") throw new Error("Planner attempt data changed during cleanup. Retry the migration.");
};
// Journal bounded pages together after Activity accepts the complete summary.
// Each page retires atomically with the exact attempt versions it covered.
const remember = async (records: Records, rows: RecordView[]) => {
  const edits: RecordEdit[] = [];
  for (let start = 0; start < rows.length; start += 100) {
    const entries = await Promise.all(
      rows.slice(start, start + 100).map(async (row) => ({ id: row.id, rev: row.rev, digest: await signature(row) })),
    );
    edits.push({ id: records.ids.create(), kind: checkpointKind, replace: { entries } });
  }
  await save(records, edits);
};

const finishCheckpoint = async (records: Records, checkpoint: RecordView) => {
  const entries = checkpoint.value.entries as { id: string; rev: number; digest: string }[];
  const rows = await records.getMany(entries.map((entry) => entry.id));
  const edits: RecordEdit[] = [drop(checkpoint)];
  for (const [index, row] of rows.entries()) {
    const saved = entries[index];
    if (row?.kind === attemptsKind && row.rev === saved.rev && (await signature(row)) === saved.digest)
      edits.push(drop(row));
  }
  await save(records, edits, rows.find((row) => row)?.at ?? checkpoint.at);
};

const migrateLegacyAttempts = async (ctx: MigrationContext) => {
  const { records } = ctx.storage;
  let after = "";
  while (true) {
    const {
      rows: [checkpoint],
    } = await records.query({ kind: checkpointKind, limit: 1 });
    if (checkpoint) {
      await finishCheckpoint(records, checkpoint);
      continue;
    }
    const {
      rows: [next],
    } = await attemptPage(records, after);
    const ticketId = next?.fields.ticketId;
    if (typeof ticketId !== "string") return;
    const rows = await readTicketAttempts(records, ticketId);
    if (!rows.length) continue;
    const ready = await publishSummary(
      ctx,
      ticketId,
      rows.map((row) => summaryLine(row.value.value as LegacyAttempt)),
    );
    if (ready) await remember(records, rows);
    else after = ticketId;
  }
};

const removeObsolete = async (records: Records) => {
  for (;;) {
    const { rows, observed } = await attemptPage(records);
    if (!rows.length) break;
    await save(
      records,
      rows.map(({ id }) => ({ id, kind: attemptsKind, delete: true })),
      observed,
    );
  }
  for (const kind of [...legacyCollections.slice(1), "legacy-auto-build"]) {
    for (;;) {
      const { rows, at } = await records.query({ kind, limit: 100 });
      if (!rows.length) break;
      await save(records, rows.map(drop), at);
    }
  }
  const ids = ["auto-build", "auto-build-supervisor"].map((key) => projectRecordId(records.projectId, key));
  const rows = (await records.getMany(ids)).filter((row): row is RecordView => row?.kind === "setting");
  if (rows.length) await save(records, rows.map(drop), rows[0]!.at);
};

export const migrateAttempts = (ctx: MigrationContext) =>
  withQueuedWriteGuard(ctx, "migrate-attempts", async () => {
    if (!(await ctx.storage.records.canMigrate())) return;
    await migrateLegacyAttempts(ctx);
    await removeObsolete(ctx.storage.records);
  });

export const migrateAttemptsHook = defineHook({
  id: "migrate-attempts",
  event: projectEvents.opened,
  run: (ctx) => migrateAttempts(ctx),
});

export const reconcileSyncedAttemptsHook = defineHook({
  id: "reconcile-synced-attempts",
  event: accountEvents.projectSyncChanged,
  run: async (ctx, status) => {
    if (status.state === "synced") await migrateAttempts(ctx);
  },
});
