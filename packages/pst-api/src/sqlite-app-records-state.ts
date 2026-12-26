import { lstatSync } from "node:fs";
import { join } from "node:path";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import {
  createSqliteCoreServices,
  createSqliteSessionEvents,
  deliverUpgradeNotifications,
  type LocalResourceCleanupHandlers,
  type SqliteDbClient,
} from "pst-db/sqlite";
import { createFilesStorageService, createSessionLogStorage } from "pst-storage";
import type { createProjectExtensionRuntimeCatalog } from "./features/extensions/project-extension-runtime-catalog";
import type { EventBus } from "./features/sync/event-bus";
import { apiLogger } from "./lib/logger";
import type { createPersonalIdentity } from "./services/personal-history/identity";
import { createProjectWork } from "./services/project-work";
import { createRecordProjectionStore } from "./services/record-storage/projections";
import { createCoreModelDeclarations } from "./services/records/core-model-declarations";
import { readPrivateRecordOwner } from "./services/records/private-owner";
import { type RecordModelInputPort, recordModelError } from "./services/records/read-model-inputs";
import { openRollbackJournal } from "./services/records/rollback-journal";
import { createAppRecordsServices } from "./services/records/service";
import { segment } from "./services/records/space-file";
import { createSqliteExtensionFileService } from "./services/sqlite-extension-files";
import { createSqliteExtensionUserData } from "./services/sqlite-extension-user-data";
import { createSqliteAppLocalServices } from "./sqlite-app-local-services";

type Catalog = Pick<ReturnType<typeof createProjectExtensionRuntimeCatalog>, "recordModelDeclarations">;

/** One SQLite app's real local/Records owners; identity and runtime remain app-owned inputs. */
export const createSqliteAppRecordsState = (input: {
  db: SqliteDbClient;
  home: string;
  storageRoot: string;
  deviceId: string;
  eventBus: EventBus;
  identity(): ReturnType<typeof createPersonalIdentity> | undefined;
  cleanup: LocalResourceCleanupHandlers;
  projectWork?: ReturnType<typeof createProjectWork>;
}) => {
  deliverUpgradeNotifications(input.db, ({ projectId, count }) => {
    apiLogger.warn(
      { event: "automation.upgrade.interrupted", project_id: projectId, count },
      "Automation runs did not resume after the upgrade. Check the archived runs before retrying.",
    );
  });
  const local = createSqliteCoreServices(input.db);
  const projectWork = input.projectWork ?? createProjectWork();
  const recordProjections = createRecordProjectionStore({
    metadata: local.projections,
    storageRoot: input.storageRoot,
    projectWork,
  });
  const privateOwner = async () => {
    const identity = input.identity();
    return identity ? readPrivateRecordOwner(identity) : undefined;
  };
  let catalog: Catalog | undefined;
  const declarations = () => {
    if (!catalog) throw recordModelError("model_source_changed", "The app runtime declaration owner is unavailable");
    return catalog.recordModelDeclarations;
  };
  const settings = () => {
    const identity = input.identity();
    if (!identity) throw recordModelError("model_source_changed", "The app identity owner is unavailable");
    return manager.core.settingModelInputs({ identity, store: app.extensionSettingsDBService });
  };
  const inputs: RecordModelInputPort = {
    capture: (request) => settings().capture(request),
    check: (owner, revision) => settings().check(owner, revision),
    watch: (owner, bundle, changed, context) => settings().watch(owner, bundle, changed, context),
  };
  const coreDeclarations = createCoreModelDeclarations({
    kindSignature: (owner, expected) => manager.records.kindSignature(owner, expected),
  });
  const rollback = openRollbackJournal(input.home, local);
  const manager = createAppRecordsServices({
    projectWork,
    upgradeJournal: rollback?.journal,
    home: input.home,
    storageRoot: input.storageRoot,
    deviceId: input.deviceId,
    eventBus: input.eventBus,
    local,
    privateOwner,
    readModels: {
      declarations: {
        capture: (owner, signal) =>
          owner.ownerId === "core" ? coreDeclarations.capture(owner, signal) : declarations().capture(owner, signal),
        check: (owner, revision) =>
          owner.ownerId === "core" ? coreDeclarations.check(owner, revision) : declarations().check(owner, revision),
        checkAdmitted(owner, revision) {
          if (owner.ownerId === "core") return coreDeclarations.checkAdmitted!(owner, revision);
          const current = declarations();
          if (!current.checkAdmitted)
            throw recordModelError("model_source_changed", "The app runtime admission owner is unavailable");
          current.checkAdmitted(owner, revision);
        },
        watch: (owner, changed) =>
          owner.ownerId === "core" ? coreDeclarations.watch(owner, changed) : declarations().watch(owner, changed),
      },
      inputs,
    },
  });
  const filesStorage = createFilesStorageService(input.storageRoot);
  const events = createSqliteSessionEvents(input.db, createSessionLogStorage(input.storageRoot));
  const app = createSqliteAppLocalServices({
    log: events.recordExit,
    projectFiles: {
      checkNew(id) {
        const root = join(input.home, "records");
        const parent = lstatSync(root, { throwIfNoEntry: false });
        if (parent && !parent.isDirectory()) throw new Error("Invalid Records directory");
        const path = join(root, segment(id));
        if (lstatSync(path, { throwIfNoEntry: false })) throw new Error("Project Records directory already exists");
      },
      projectCreated: manager.records.projectCreated,
      async projectDeleted(id) {
        // Startup can replay a committed deletion before the project service exists.
        const held = projectWork.blocked(id);
        if (!held) projectWork.freeze(id);
        try {
          await recordProjections.removeProject(id);
          await manager.records.projectDeleted(id);
          await filesStorage.removeProject(id);
        } finally {
          if (!held) projectWork.release(id);
        }
      },
    },
    db: input.db,
    core: manager.core,
    history: local.history,
    cleanup: { ...input.cleanup, removeSessionEvents: events.removeSessionEvents },
  });
  let closeJob: Promise<void> | undefined;
  const close = () => {
    if (closeJob) return closeJob;
    const completion = Promise.withResolvers<void>();
    closeJob = completion.promise;
    void (async () => {
      const failures: unknown[] = [];
      for (const stop of [
        () => app.close(),
        recordProjections.close,
        () => manager.records.close(),
        () => rollback?.close(),
      ]) {
        try {
          await stop();
        } catch (error) {
          failures.push(error);
        }
      }
      if (failures.length === 1) throw failures[0];
      if (failures.length) throw new AggregateError(failures, "SQLite app source and Records cleanup failed");
    })().then(completion.resolve, completion.reject);
    return closeJob;
  };
  const extensionBindings = {
    extensionUserDataService: createSqliteExtensionUserData(app, manager),
    recovery: manager.recovery,
    assetTransferService: manager.extensionAssets,
    storage: {
      extensionApiMode: recordsExtensionApi,
      recordStorageService: manager.records,
      resolveRecordOwner: app.extensionOwners.resolveActive,
      // Model admission can run during extension discovery, before startup resolves.
      attachCatalog(ready: Catalog) {
        if (catalog && catalog !== ready) throw new Error("SQLite extension catalog is already attached");
        catalog = ready;
      },
    },
    preferences: app.preferencesDBService,
    projectsDBService: app.projectsDBService,
    extensionInstancesDBService: app.extensionInstancesDBService,
    installedExtensionSourcesDBService: app.installedExtensionSourcesDBService,
    extensionConnectionsDBService: app.extensionConnectionsDBService,
  };
  const extensionFiles = (
    files: Parameters<typeof createSqliteExtensionFileService>[2],
    beforeWrite: Parameters<typeof createSqliteExtensionFileService>[3],
  ) => createSqliteExtensionFileService(app, input.storageRoot, files, beforeWrite);
  const sessionEvents = {
    recentSessionActions: events.recentSessionActions,
    appendSessionEvent: events.appendSessionEvent,
    lastSessionExit: events.lastSessionExit,
  };
  return {
    local,
    manager,
    projectWork,
    recordProjections,
    app,
    sessionEvents,
    privateOwner,
    extensionBindings,
    extensionFiles,
    close,
  };
};
