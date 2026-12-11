import type { Change, JsonObject, Store } from "pstdio-records";
import { applyVisible, references } from "pstdio-records";
import type { LocalRecordServices } from "./types";

/** Local file refs are strong; missing session/workspace targets remain valid weak refs. */
export const validateFileReferences = (input: {
  files: LocalRecordServices["files"];
  projectId: string;
  store: Store;
  changes: Change[];
}) => {
  const visible = new Map<string, { kind: string; val: JsonObject } | undefined>();
  const deleted = new Set<string>();
  for (const change of input.changes) {
    const previous = visible.has(change.id) ? visible.get(change.id) : input.store.get(change.id);
    if (deleted.has(change.id) || change.del || (previous && "vdeleted" in previous && previous.vdeleted)) {
      deleted.add(change.id);
      visible.set(change.id, undefined);
      continue;
    }
    visible.set(change.id, { kind: change.kind, val: applyVisible(previous?.val ?? {}, change, {}) });
  }
  for (const [id, row] of visible) {
    if (!row) continue;
    for (const ref of references(id, row.val, input.store.schema[row.kind])) {
      if (!ref.dst.startsWith("file:")) continue;
      const file = input.files.get(ref.dst.slice(5));
      if (!file || file.project_id !== input.projectId) throw new Error("file_reference_unavailable");
    }
  }
};
