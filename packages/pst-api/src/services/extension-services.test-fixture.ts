import { dirname } from "node:path";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { EventBus } from "../features/sync/event-bus";
import { createRecordsBoardSync } from "../features/views/records-board-sync";
import type { createExtensionService } from "./extension-service";
import { type LocalServices, testLocalServices } from "./local-services.test-fixture";
import { createProjectService } from "./project-service";
import { createSqliteSyncService } from "./sqlite-sync-service";
import { createSyncService } from "./sync-service";

// Construct services without starting background discovery. Tests control
// exactly when a project rescan or a source watcher runs.
const openServices = (store: LocalServices, storageRoot: string) => {
  const eventBus = new EventBus();
  const extensionApiMode = "state" in store ? recordsExtensionApi : legacyExtensionApi;
  const sync = () => {
    if ("db" in store) return { syncService: createSyncService({ db: store.db }), close: () => {} };
    const { app, manager, projectWork } = store.state;
    const boards = createRecordsBoardSync({
      records: manager.records,
      eventBus,
      projectWork,
      projectIds: app.syncState.projectIds,
    });
    return { syncService: createSqliteSyncService({ local: app.syncState, boards }), close: boards.close };
  };
  const { syncService, close } = sync();
  const projectService = createProjectService({
    projectsDBService: store.projects,
    syncService,
    eventBus,
    work: "state" in store ? store.state.projectWork : undefined,
  });
  const deps = {
    extensionApiMode,
    projectService,
    extensionInstancesService: store.instances,
    installedExtensionSourcesService: store.sources,
    extensionUserDataService: store.extensionUserDataService,
    recovery: store.recovery,
  } satisfies Parameters<typeof createExtensionService>[0];
  return { deps, tempRoot: dirname(storageRoot), close };
};

export type ExtensionFixtureDeps = ReturnType<typeof openServices>["deps"];
export const testExtensionServices = (
  name: string,
  run: (deps: ExtensionFixtureDeps, tempRoot: string) => Promise<void>,
) =>
  testLocalServices(name, async (store, storageRoot) => {
    const fixture = openServices(store, storageRoot);
    try {
      await run(fixture.deps, fixture.tempRoot);
    } finally {
      await fixture.close();
    }
  });
