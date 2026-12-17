import { defineCommand, type ExtensionContextBase, l10n, params } from "@pstdio/sdk/extensions";
import { changed } from "./events";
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
    let saved = await loadStoredRoutine(ctx, routineId);
    while (true) {
      if (saved.routine.revision !== expectedRevision) throw new StaleRevision();
      if (await deleteRoutineBatch(ctx, saved)) break;
      saved = await loadStoredRoutine(ctx, routineId);
    }
    await changed(ctx, saved.routine.agentId).catch(() => undefined);
    return { routineId, deleted: true };
  },
});

// Keep the configuration revision so an interrupted request can resume.
// The storage revision guards each batch, including scheduler recovery.
// Run receipts belong to Activity and outlive the routine.
export async function deleteRoutineBatch(
  ctx: ExtensionContextBase,
  { record, routine }: Awaited<ReturnType<typeof loadStoredRoutine>>,
) {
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
  requireSaved(
    await records.commitIfCurrent({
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
    }),
  );
  return done;
}
