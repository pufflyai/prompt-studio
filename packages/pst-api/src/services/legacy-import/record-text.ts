import type { LegacyRecordRow } from "pst-db";
import { type OrderedTextChange, openOrderedText, prepareOrderedText } from "pst-sync/records";
import { type Change, joinPath, mergeText, type RecordState, type Save, splitPath, valueAt } from "pstdio-records";

// Only the self-contained state enters the new wire format. Keep the original
// seed and path with the change until replay has checked its provenance.
const sources = new WeakMap<Change, OrderedTextChange[]>();
export const rememberTextEdits = (change: Change, edits: OrderedTextChange[]) => {
  sources.set(change, edits);
};

// Convert deltas into self-contained drafts before writing pending pages. A
// refused earlier operation can no longer strand its successor's insertions.
const completeTexts = async (id: string, row: LegacyRecordRow, canonical: RecordState | undefined, pending: Save[]) => {
  const states = { ...canonical?.texts };
  for (const save of pending) {
    for (const change of save.changes) {
      if (change.id !== id || !change.text) continue;
      for (const text of sources.get(change) ?? []) {
        const path = joinPath(...text.path.slice(1));
        const { state } = mergeText([states[path], text.update]);
        const { document } = await openOrderedText(
          row.recordId,
          row.canonical?.lifetime ?? "initial",
          text.path,
          row.canonical?.value ?? null,
          { state, seed: text.seed, pending: [] },
        );
        try {
          if (document.store.pendingStructs || document.store.pendingDs)
            throw new Error("Incomplete legacy text history");
          change.text[path] = states[path] = state;
        } finally {
          document.destroy();
        }
      }
      sources.delete(change);
    }
  }
};

// Before the first editor opens a released ticket its declared fields may
// still be plain strings. Use the same genesis as that editor so independent
// imports and the first offline edit all share the original characters.
export const seedDeclaredFields = async (row: LegacyRecordRow, record: RecordState, fields: readonly string[]) => {
  for (const path of fields) {
    if (record.texts?.[path] !== undefined || typeof valueAt(record.val, path) !== "string") continue;
    const seed = await prepareOrderedText({
      recordId: row.recordId,
      lifetime: row.canonical?.lifetime ?? "initial",
      path: ["value", ...splitPath(path)],
      value: { value: record.val },
    });
    record.texts ??= {};
    record.texts[path] = seed.update;
  }
};

export const prepareImportedText = async (
  id: string,
  row: LegacyRecordRow,
  record: RecordState | undefined,
  pending: Save[],
  fields: readonly string[] | undefined,
  joined: boolean,
) => {
  if (record && row.canonical && !row.canonical.deleted) {
    for (const [key, graph] of Object.entries(row.canonical.texts ?? {})) {
      if (!key.startsWith("/value/") || graph.pending.length) throw new Error("Unresolved legacy text history");
      const path = key.slice("/value".length);
      if (mergeText([graph.state]).text !== valueAt(record.val, path)) throw new Error("Legacy text mismatch");
      record.texts![path] = graph.state;
    }
  }
  if (pending.length) await completeTexts(id, row, record, pending);
  if (!record || record.deleted || !fields?.length || (pending.length && !joined)) return;
  // Do not seed over unsent edits. Plain assignments remain ordinary edits
  // until ordered, and queued text already carries its own complete history.
  const changes = pending.flatMap((save) => save.changes.filter((change) => change.id === id));
  const paths = changes.flatMap((change) => [
    ...Object.keys(change.set ?? {}),
    ...(change.unset ?? []),
    ...Object.keys(change.text ?? {}),
  ]);
  await seedDeclaredFields(
    row,
    record,
    fields.filter(
      (field) => !paths.some((path) => path === field || path.startsWith(`${field}/`) || field.startsWith(`${path}/`)),
    ),
  );
};
