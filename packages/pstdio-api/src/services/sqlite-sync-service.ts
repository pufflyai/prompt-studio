import type { createSqliteSyncState } from "pstdio-db/sqlite";
import type { SyncState } from "../features/sync/synced-tables";
import type { createRecordsBoardSync } from "../features/views/records-board-sync";
import { createSyncService, type SyncServiceDeps } from "./sync-service";

export const createSqliteSyncService = (input: {
  local: ReturnType<typeof createSqliteSyncState>;
  boards: Pick<ReturnType<typeof createRecordsBoardSync>, "snapshot">;
  personalState?: SyncServiceDeps["personalState"];
}) => {
  const state: SyncState = {
    getFullState: async () => ({ ...(await input.local.getFullState()), ...(await input.boards.snapshot()) }),
    cascadeDeletes: async (table, id) => {
      if (table === "board_views") {
        const snapshot = await input.boards.snapshot();
        return snapshot.board_views.some((row) => row.id === id) ? [{ table, id }] : [];
      }
      const local = await input.local.cascadeDeletes(table, id);
      if (table !== "projects" || !local.length) return local;
      const snapshot = await input.boards.snapshot();
      const derived = (["board_views", "board_default_views"] as const).flatMap((table) =>
        snapshot[table].filter((row) => row.project_id === id).map((row) => ({ table, id: row.id })),
      );
      return [...derived, ...local];
    },
  };
  return createSyncService({ state, personalState: input.personalState });
};
