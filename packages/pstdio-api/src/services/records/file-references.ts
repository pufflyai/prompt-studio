import type { Change, JsonObject, Store } from "pstdio-records";
import { applyVisible, references, valueAt } from "pstdio-records";
import { kindName, recordId, requestHash } from "./identity";
import { coreReferenceTarget } from "./references";
import type { LocalRecordServices } from "./types";

type VisibleRecord = { kind: string; val: JsonObject };
const changedRecords = (store: Store, changes: Change[]) => {
  const visible = new Map<string, VisibleRecord | undefined>();
  const deleted = new Set<string>();
  for (const change of changes) {
    const previous = visible.has(change.id) ? visible.get(change.id) : store.get(change.id);
    if (deleted.has(change.id) || change.del || (previous && "vdeleted" in previous && previous.vdeleted)) {
      deleted.add(change.id);
      visible.set(change.id, undefined);
      continue;
    }
    visible.set(change.id, { kind: change.kind, val: applyVisible(previous?.val ?? {}, change, {}) });
  }
  return visible;
};

export const assertUnchangedRecordReferences = (store: Store, changes: Change[]) => {
  for (const [id, row] of changedRecords(store, changes)) {
    const previous = store.get(id);
    const field = store.schema[row?.kind ?? previous?.kind ?? ""]?.refs;
    if (!field) continue;
    const before = previous && !previous.vdeleted ? valueAt(previous.val, field) : undefined;
    const after = row ? valueAt(row.val, field) : undefined;
    if (requestHash(before ?? null) !== requestHash(after ?? null))
      throw new Error("Anchor validators cannot mutate resource links.");
  }
};

const validateCoreTargets = (store: Store, row: VisibleRecord, visible: ReturnType<typeof changedRecords>) => {
  const field = store.schema[row.kind]?.refs;
  const details = field ? valueAt(row.val, field) : undefined;
  if (!details || typeof details !== "object" || Array.isArray(details)) return;
  for (const [key, detail] of Object.entries(details)) {
    const target = key.slice(key.indexOf(":") + 1);
    const marker = coreReferenceTarget(detail, target, row.kind.split("/")[0]!);
    if (!marker) continue;
    const kind = kindName(marker.ownerId, marker.kind);
    const targetId = recordId(marker.ownerId, marker.id);
    const record = visible.has(targetId) ? visible.get(targetId) : store.get(targetId);
    if (!store.schema[kind] || (record && record.kind !== kind)) throw new Error("core_item_reference_kind_mismatch");
  }
};

/** Local file refs are strong; missing session/workspace targets remain valid weak refs. */
export const validateFileReferences = (input: {
  files: LocalRecordServices["files"];
  projectId: string;
  store: Store;
  changes: Change[];
}) => {
  const visible = changedRecords(input.store, input.changes);
  for (const [id, row] of visible) {
    if (!row) continue;
    const schema = input.store.schema[row.kind];
    validateCoreTargets(input.store, row, visible);
    for (const ref of references(id, row.val, schema)) {
      if (!ref.dst.startsWith("file:")) continue;
      const file = input.files.get(ref.dst.slice(5));
      if (!file || file.project_id !== input.projectId) throw new Error("file_reference_unavailable");
    }
  }
};
