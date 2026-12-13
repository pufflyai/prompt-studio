import { createSqliteCoreServices, type LocalResourceCleanupHandlers, type SqliteDbClient } from "pstdio-db/sqlite";
import type { createProjectExtensionRuntimeCatalog } from "./features/extensions/project-extension-runtime-catalog";
import type { EventBus } from "./features/sync/event-bus";
import type { createPersonalIdentity } from "./services/personal-history/identity";
import { createCoreModelDeclarations } from "./services/records/core-model-declarations";
import { readPrivateRecordOwner } from "./services/records/private-owner";
import { type RecordModelInputPort, recordModelError } from "./services/records/read-model-inputs";
import { createAppRecordsServices } from "./services/records/service";
import { createSqliteAppLocalServices } from "./sqlite-app-local-services";

/** One SQLite app's real local/Records owners; identity and runtime remain app-owned inputs. */
export const createSqliteAppRecordsState = (input: {
  db: SqliteDbClient;
  home: string;
  storageRoot: string;
  deviceId: string;
  eventBus: EventBus;
  identity(): ReturnType<typeof createPersonalIdentity> | undefined;
  runtime(): Pick<ReturnType<typeof createProjectExtensionRuntimeCatalog>, "recordModelDeclarations"> | undefined;
  cleanup: LocalResourceCleanupHandlers;
}) => {
  const local = createSqliteCoreServices(input.db);
  const privateOwner = async () => {
    const identity = input.identity();
    return identity ? readPrivateRecordOwner(identity) : undefined;
  };
  const declarations = () => {
    const runtime = input.runtime();
    if (!runtime) throw recordModelError("model_source_changed", "The app runtime declaration owner is unavailable");
    return runtime.recordModelDeclarations;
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
  const manager = createAppRecordsServices({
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
  const app = createSqliteAppLocalServices({
    db: input.db,
    core: manager.core,
    history: local.history,
    cleanup: input.cleanup,
  });
  let closeJob: Promise<void> | undefined;
  const close = () => {
    if (closeJob) return closeJob;
    const completion = Promise.withResolvers<void>();
    closeJob = completion.promise;
    void (async () => {
      const failures: unknown[] = [];
      for (const stop of [() => app.close(), () => manager.records.close()]) {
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
  return { local, manager, app, privateOwner, close };
};
