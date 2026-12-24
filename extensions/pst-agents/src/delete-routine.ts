import { defineCommand, type ExtensionContextBase, l10n, params } from "@pstdio/sdk/extensions";
import { changed } from "./events";
import { requireLocalProject } from "./profiles";
import { occurrenceIndex } from "./routine-indexes";
import { loadStoredRoutine } from "./routine-store";
import { requireSaved, StaleRevision } from "./storage";

export const deleteRoutine = defineCommand({
  id: "routines.delete",
  title: l10n("routines.delete", "Delete routine"),
  cli: true,
  mutating: true,
  params: {
    routineId: params.text({ required: true, label: "Routine" }),
    expectedRevision: params.text({ required: true, label: "Current revision" }),
  },
  async run(ctx, { routineId, expectedRevision }) {
    let saved: SavedRoutine | null = await loadStoredRoutine(ctx, routineId);
    if (saved.routine.revision !== expectedRevision) throw new StaleRevision();
    while (saved) saved = await deleteRoutineBatch(ctx, saved);
    return { routineId, deleted: true };
  },
});

type SavedRoutine = Awaited<ReturnType<typeof loadStoredRoutine>>;

async function resumeDeletion(ctx: ExtensionContextBase, saved: SavedRoutine) {
  const record = await ctx.storage.records.read(saved.record.recordId);
  if (record.deleted) return null;
  const next = await loadStoredRoutine(ctx, saved.routine.id, record);
  if (!next.routine.deleting || next.routine.revision !== saved.routine.revision) throw new StaleRevision();
  return next;
}

// Keep the configuration revision so an interrupted request can resume.
// The storage revision guards each batch, including scheduler recovery.
// Run receipts belong to Activity and outlive the routine.
export async function deleteRoutineBatch(ctx: ExtensionContextBase, saved: SavedRoutine) {
  const { record, routine } = saved;
  const { records } = ctx.storage;
  if (routine.active || routine.activeOccurrenceId || routine.pendingOccurrenceId)
    throw new Error("Wait for the current run to finish before deleting this routine.");
  const page = await records.query({
    index: occurrenceIndex.name,
    fields: [],
    where: { field: "routineId", op: "eq", value: routine.id },
    limit: 99,
  });
  const occurrences = await Promise.all(page.records.map((row) => records.read(row.recordId)));
  const done = !page.cursor;
  await requireLocalProject(ctx);
  const outcome = await records.commitIfCurrent({
    operationId: crypto.randomUUID(),
    edits: [
      {
        recordId: record.recordId,
        expectedRevision: record.revision,
        ...(done ? { deleted: true } : { set: { "/enabled": false, "/deleting": true } }),
      },
      ...occurrences.map((item) => ({
        recordId: item.recordId,
        expectedRevision: item.revision,
        deleted: true,
      })),
    ],
  });
  if (!outcome || outcome.state === "refused") {
    const next = await resumeDeletion(ctx, saved);
    if (next && next.record.revision === record.revision) throw new StaleRevision();
    return next;
  }
  requireSaved(outcome);
  if (!routine.deleting || done) await changed(ctx, routine.agentId).catch(() => undefined);
  return done ? null : resumeDeletion(ctx, saved);
}
