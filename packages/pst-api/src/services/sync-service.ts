import type { PhysicalSyncedTable, SyncState } from "../features/sync/synced-tables";

export { SYNCED_TABLES } from "../features/sync/synced-tables";

export interface SyncServiceDeps {
  state: SyncState;
  personalState?: () => Promise<Record<string, unknown[]>>;
}

export const createSyncService = (deps: SyncServiceDeps) => ({
  getFullState: async () => {
    const state = await deps.state.getFullState();
    const personal = await deps.personalState?.();
    for (const [table, rows] of Object.entries(personal ?? {})) state[table] = [...state[table], ...rows];
    return state;
  },
  cascadeDeletes: (table: PhysicalSyncedTable, id: string) => deps.state.cascadeDeletes(table, id),
});
