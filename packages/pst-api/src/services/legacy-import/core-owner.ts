import { isDeepStrictEqual } from "node:util";
import {
  applyVisible,
  emptyRecord,
  flatten,
  type JsonObject,
  type RecordState,
  type Save,
  visible,
} from "pstdio-records";

export type CoreMapping = {
  id: string;
  kind: string;
  immutable: boolean;
  value: (raw: JsonObject, deleted: boolean) => JsonObject;
};

// The legacy projection has already been checked against the original edits.
// Translate each edit in place to keep its operation, conditions and group order.
export const coreOwnerRecord = (
  { id, kind, immutable, value }: CoreMapping,
  original: RecordState,
  base: RecordState | undefined,
  pending: Save[],
  stamp: (record: RecordState) => RecordState,
) => {
  const canonical = base ? emptyRecord(id, kind) : undefined;
  let raw = base?.val ?? {};
  let previous: JsonObject = {};
  if (canonical && base) {
    previous = canonical.val = value(raw, base.deleted);
    stamp(canonical);
  }
  for (const save of pending) {
    const changes = save.changes.filter((change) => change.id === original.id);
    if (changes.length !== 1) throw new Error("Invalid legacy core group");
    const change = changes[0]!;
    if (change.text || (immutable && Object.keys(previous).length)) throw new Error("Invalid legacy core edit");
    raw = change.del ? {} : applyVisible(raw, change, {});
    const next = value(raw, !!change.del);
    const set = flatten(next);
    const unset = Object.keys(flatten(previous)).filter((path) => !Object.hasOwn(set, path));
    save.changes[save.changes.indexOf(change)] = { id, kind, set, ...(unset.length ? { unset } : {}) };
    previous = next;
  }
  const record = visible(id, kind, canonical, pending);
  if (!record || !isDeepStrictEqual(record.val, value(original.val, original.vdeleted)))
    throw new Error("Core record verification failed");
  return record;
};
