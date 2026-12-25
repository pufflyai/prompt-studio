import type { DbClient } from "pst-db";
import { collectCascadeDeletes } from "./cascade-deletes";
import { getFullState } from "./get-full-state";
import type { SyncState } from "./synced-tables";

export const createLegacySyncState = (db: DbClient): SyncState => ({
  getFullState: () => getFullState(db),
  cascadeDeletes: (table, id) => collectCascadeDeletes(db, table, id),
});
