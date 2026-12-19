import type { DbClient } from "pstdio-db";
import type { PhysicalSyncedTable, SyncState } from "../features/sync/synced-tables";

export { SYNCED_TABLES } from "../features/sync/synced-tables";

export type SyncServiceDeps = ({ db: DbClient } | { state: SyncState }) & {
  personalState?: () => Promise<Record<string, unknown[]>>;
};

export const createSyncService = (deps: SyncServiceDeps) => ({
  getFullState: async () => {
    const state =
      "state" in deps
        ? await deps.state.getFullState()
        : await (await import("../features/sync/get-full-state")).getFullState(deps.db);
    const personal = await deps.personalState?.();
    for (const [table, rows] of Object.entries(personal ?? {})) state[table] = [...state[table], ...rows];
    return state;
  },
  cascadeDeletes: async (table: PhysicalSyncedTable, id: string) =>
    "state" in deps
      ? deps.state.cascadeDeletes(table, id)
      : (await import("../features/sync/cascade-deletes")).collectCascadeDeletes(deps.db, table, id),
});
