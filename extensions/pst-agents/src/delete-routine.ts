import { defineCommand, type ExtensionContextBase, l10n, params } from "@pstdio/sdk/extensions";
import { changed } from "./events";
import { requireLocalProject } from "./profiles";
import { loadStoredRoutine } from "./routine-store";
import { commitChanges, requireSaved, StaleRevision, sameRecord } from "./storage";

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
  const record = await ctx.storage.records.get(saved.record.id);
  if (!record) return null;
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
    kind: "routine-occurrences",
    orderBy: "dueAt",
    where: { routineId: routine.id },
    limit: 99,
  });
  const done = !page.next;
  await requireLocalProject(ctx);
  const outcome = await commitChanges(ctx.storage, [
    done ? { target: record, remove: true } : { target: record, set: { "/enabled": false, "/deleting": true } },
    ...page.rows.map((target) => ({ target, remove: true as const })),
  ]);
  if (outcome.state === "refused") {
    const next = await resumeDeletion(ctx, saved);
    if (next && sameRecord(record, next.record)) throw new StaleRevision();
    return next;
  }
  requireSaved(outcome);
  if (!routine.deleting || done) await changed(ctx, routine.agentId).catch(() => undefined);
  return done ? null : resumeDeletion(ctx, saved);
}
