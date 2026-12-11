import type { Change, SaveOptions } from "pstdio-records";
import type { SpaceHandle } from "./service";

/** Host-authored changes participate in the same local observation guard as extension writes. */
export const authorChanges = (handle: SpaceHandle, changes: Change[], options: SaveOptions = {}) => {
  handle.validateReferences(changes);
  const before = new Map([...new Set(changes.map((change) => change.id))].map((id) => [id, handle.store.get(id)]));
  const save = handle.replica.save(changes, options);
  handle.local.record(save.changes, before, (id) => handle.store.get(id));
  return save;
};
