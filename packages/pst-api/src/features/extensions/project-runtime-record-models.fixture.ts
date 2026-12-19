import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import type { RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import { openSqliteDatabase } from "pstdio-db/sqlite";
import { type LoadedExtensionSource, stopExtensionPreparation } from "pstdio-extensions";
import { Store } from "pstdio-records";
import { createPersonalIdentity } from "../../services/personal-history/identity";
import { createSqliteAppRecordsState } from "../../sqlite-app-records-state";
import { EventBus } from "../sync/event-bus";
import { createProjectExtensionRuntimeCatalog } from "./project-extension-runtime-catalog";

export const runtimeTaskModel: RecordReadModelBundle = {
  id: "tasks",
  version: 1,
  inputs: { workflow: { type: "object", source: { setting: "workflow.statuses" } } },
  models: {
    task: {
      kinds: ["task"],
      fields: { position: { type: "string", role: "key", path: ["position"] } },
    },
  },
  plans: { all: { model: "task", fields: ["position"], orderBy: [{ field: "position", direction: "asc" }] } },
};
export const runtimeWorkflow = {
  completedStatusIds: ["done"],
  blockedStatusIds: [],
  activeStatusIds: [],
  mergeTargetStatusId: null,
};

export const recordRuntimeFixture = async (observer?: { onPublish?(): void }) => {
  const home = mkdtempSync(join(tmpdir(), "record-runtime-"));
  writeFileSync(join(home, "package.json"), "{}");
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const eventBus = new EventBus();
  let sharedIdentity: ReturnType<typeof createPersonalIdentity> | undefined;
  let runtimeCatalog: ReturnType<typeof createProjectExtensionRuntimeCatalog> | undefined;
  const recordsState = createSqliteAppRecordsState({
    db: connection.db,
    home,
    storageRoot: join(home, "storage"),
    deviceId: "device",
    eventBus,
    identity: () => sharedIdentity,
    runtime: () => runtimeCatalog,
    cleanup: {
      onCleanupError: (error) => {
        throw error;
      },
      onRepaired: () => {},
    },
  });
  const { local, manager: services, app: localApp } = recordsState;
  const projectService = localApp.projectsDBService;
  local.projects.create({ id: "p", name: "Project" });
  const owner = { projectId: "p", ownerId: "pstdio.planner" };
  const installed = local.extensions.register({
    install_name: "planner",
    extension_id: owner.ownerId,
    display_name: "Planner",
    source_kind: "local_path",
    source_path: home,
    source_hash: "fixture-source-v1",
  });
  local.extensions.enable("p", installed.id);
  const instances = localApp.extensionInstancesDBService;
  const installedSources = localApp.installedExtensionSourcesDBService;
  const source: LoadedExtensionSource = {
    sourcePath: join(home, "extension.ts"),
    packagePath: home,
    sourceKind: "local_path",
    extensionApiMode: recordsExtensionApi,
    manifest: {
      id: owner.ownerId,
      name: "planner",
      displayName: "Planner",
      publisher: "pstdio",
      version: "1.0.0",
      main: "./extension.ts",
      enginesPstdio: "^0.7.0",
    },
    definition: {
      storage: {
        kinds: { task: { indexes: [{ orderBy: ["position"] }] } },
        readModels: [structuredClone(runtimeTaskModel)],
      },
      settings: {
        properties: {
          "workflow.statuses": { type: "object", scope: "project", default: structuredClone(runtimeWorkflow) },
        },
      },
    },
  };
  const identity = createPersonalIdentity({
    account: {
      watch: () => () => {},
      status: async () => ({ login: null, cloudProjects: [], cloudProjectsLoaded: true, features: null }),
    },
    eventBus,
    changed: () => {},
  });
  sharedIdentity = identity;
  await identity.read();
  let releaseAdmission = () => {};
  let stopAdmission = () => {};
  let loadGate:
    | {
        entered: ReturnType<typeof Promise.withResolvers<void>>;
        released: ReturnType<typeof Promise.withResolvers<void>>;
      }
    | undefined;
  const catalog = createProjectExtensionRuntimeCatalog({
    extensionApiMode: recordsExtensionApi,
    projectService,
    workspaceService: { getDefault: async () => null, list: async () => [] },
    extensionService: {
      listEnabledSourcesForProject: async (projectId) => {
        const rows = await instances.list({ scope_type: "project", scope_id: projectId });
        return Promise.all(
          rows
            .filter((row) => row.enabled)
            .map(async (instance) => ({
              instance,
              installedSource: (await installedSources.get(instance.installed_extension_id))!,
            })),
        );
      },
    },
    loadSources: async () => {
      const current = loadGate;
      loadGate = undefined;
      if (current) {
        current.entered.resolve();
        await current.released.promise;
      }
      return { sources: [source], diagnostics: [] };
    },
    recordStorageService: services.records,
    resolveRecordOwner: localApp.extensionOwners.resolveActive,
    observer,
  });
  runtimeCatalog = catalog;
  return {
    ...services,
    catalog,
    source,
    owner,
    installed,
    local,
    connection,
    pauseNextSourceLoad() {
      const entered = Promise.withResolvers<void>();
      const released = Promise.withResolvers<void>();
      loadGate = { entered, released };
      return { entered: entered.promise, release: released.resolve };
    },
    setWorkflow: (value: typeof runtimeWorkflow) =>
      services.core.preferences.set({
        scope: "project",
        scopeId: "p",
        projectId: "p",
        extensionId: owner.ownerId,
        key: "setting:workflow.statuses",
        sync: "device",
        value: { value, created_at: "2026-12-01T00:00:00.000Z" },
      }),
    pauseAdmittedDurability() {
      const entered = Promise.withResolvers<void>();
      const released = Promise.withResolvers<void>();
      const durable = Store.prototype.durable;
      let held: Store | undefined;
      const spy = spyOn(Store.prototype, "durable").mockImplementation(function (this: Store) {
        const barrier = durable.call(this);
        if (held || this.path !== join(realpathSync(home), "records", "p", "project.db")) return barrier;
        const phase = this.idx.db.query<{ phase: string }, []>("SELECT phase FROM rm_installations LIMIT 1").get();
        if (phase?.phase !== "heads_applied") return barrier;
        held = this;
        return barrier.then(async () => {
          entered.resolve();
          await released.promise;
        });
      });
      releaseAdmission = released.resolve;
      stopAdmission = () => spy.mockRestore();
      return {
        entered: entered.promise,
        release: releaseAdmission,
        heads: () => held!.idx.db.query("SELECT owner,bundle,context FROM rm_heads ORDER BY owner,bundle").all(),
        pending: () => held!.idx.db.query("SELECT phase FROM rm_installations").all(),
      };
    },
    async close() {
      releaseAdmission();
      stopAdmission();
      loadGate?.released.resolve();
      await catalog.close?.();
      await recordsState.close();
      await identity.close();
      await stopExtensionPreparation();
      connection.close();
      rmSync(home, { recursive: true, force: true });
    },
  };
};

import { spyOn } from "bun:test";
