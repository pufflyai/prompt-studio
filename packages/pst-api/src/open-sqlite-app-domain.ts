import { createSqliteEnvironmentAppService, openSqliteDatabase } from "pst-db/sqlite";
import { ensureStorageRoot } from "pst-storage";
import type { AppLifecycle } from "./app-contracts";
import { createAppLocalDomainServices } from "./app-local-domain-services";
import { createAppRecordsBindings } from "./app-records-bindings";
import { createRecordsBoardSync } from "./features/views/records-board-sync";
import { createSqliteSyncService } from "./services/sqlite-sync-service";
import { createSqliteAppRecordsState } from "./sqlite-app-records-state";

type State = ReturnType<typeof createSqliteAppRecordsState>;
type OpenInput = Parameters<typeof openSqliteDatabase>[0] &
  Pick<Parameters<typeof createSqliteAppRecordsState>[0], "identity" | "storageRoot" | "eventBus" | "cleanup"> &
  Pick<Parameters<typeof createAppLocalDomainServices>[0], "projectWork" | "workspaceHooks"> & {
    lifecycle?: AppLifecycle;
    personalState?: Parameters<typeof createSqliteSyncService>[0]["personalState"];
    beforeFileWrite: Parameters<State["extensionFiles"]>[1];
  };

// The host supplies the identity, publication policy and workspace event hooks.
// This layer owns the entire local writer lifetime, including failed startup.
export const openSqliteAppDomain = async (input: OpenInput) => {
  if (input.home === ":memory:") throw new Error("Records requires a filesystem home");
  const connection = openSqliteDatabase({ home: input.home, experimental: input.experimental });
  const stops: Array<() => void | Promise<void>> = [connection.close];
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= Promise.resolve().then(async () => {
      const failures: unknown[] = [];
      for (const stop of stops.reverse()) {
        try {
          await stop();
        } catch (error) {
          failures.push(error);
        }
      }
      if (failures.length === 1) throw failures[0];
      if (failures.length) throw new AggregateError(failures, "SQLite app shutdown failed");
    }));
  try {
    input.lifecycle?.onDatabaseLockAcquired?.();
    const { db, home } = connection;
    const { storageRoot, eventBus, identity, cleanup, projectWork, workspaceHooks } = input;
    ensureStorageRoot(storageRoot);
    const { environmentId: deviceId } = await createSqliteEnvironmentAppService(db).get();
    const state = createSqliteAppRecordsState({ db, home, storageRoot, deviceId, eventBus, identity, cleanup });
    stops.push(state.close);
    await state.app.recover();
    const { records } = state.manager;
    const boards = createRecordsBoardSync({ records, eventBus, projectIds: state.app.syncState.projectIds });
    stops.push(boards.close);
    const local = createAppLocalDomainServices({
      dbs: state.app,
      storageRoot,
      eventBus,
      projectWork,
      workspaceHooks,
      syncService: createSqliteSyncService({ local: state.app.syncState, boards, personalState: input.personalState }),
    });
    stops.push(local.projectService.stopSetups);
    await local.fileService.recoverRemovals();
    const domain = {
      ...local,
      ...createAppRecordsBindings(state.manager),
      extensionFileService: state.extensionFiles(local.fileService, input.beforeFileWrite),
      scheduleCursors: state.local.schedules,
      recordsRecovery: state.manager.recovery,
      environmentService: state.app.environmentDBService,
    };
    return { state, deviceId, domain, close };
  } catch (error) {
    try {
      await close();
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], "SQLite app startup and cleanup failed");
    }
    throw error;
  }
};
