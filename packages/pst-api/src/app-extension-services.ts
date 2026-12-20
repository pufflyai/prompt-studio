import { join } from "node:path";
import type { legacyExtensionApi, recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import type {
  createExtensionInstancesDBService,
  createExtensionUserDataDBService,
  createInstalledExtensionSourcesDBService,
} from "pstdio-db";
import type { AppConfig } from "./app-config";
import type { AppDependencies } from "./app-contracts";
import { createAppExtensionRuntime } from "./app-extension-runtime";
import { waitForExtensionStartup } from "./app-extension-startup";
import { createCatalogInstaller, createSingleCatalogInstaller } from "./features/extensions/catalog-installation";
import { createConnectionSecretStore } from "./features/extensions/default-connection-secret-store";
import {
  createExtensionConnectionService,
  createExtensionConnectionsApi,
} from "./features/extensions/extension-connection-service";
import { subscribeExtensionEnablementInvalidation } from "./features/extensions/extension-enablement-invalidation";
import { createExtensionProcessOwners } from "./features/extensions/extension-process-owners";
import { createExtensionReleasePrefetcher } from "./features/extensions/extension-release-prefetch";
import type { LoadedExtensionSnapshot } from "./features/extensions/extension-runtime";
import type { ExtensionStorageIndexService } from "./features/extensions/extension-storage-indexes";
import { createExtensionTargets } from "./features/extensions/extension-targets";
import { installExtensionPack } from "./features/extensions/install-extension-pack";
import { installExtensionSource } from "./features/extensions/install-extension-source";
import { createInstalledExtensionRuntime } from "./features/extensions/installed-extension-runtime";
import { createProcessEnvironmentPermissions } from "./features/extensions/process-environment/permissions";
import { hasInstalledSource } from "./features/extensions/project-extension-instance";
import { completeProjectExtensionInstallation } from "./features/extensions/project-extension-lifecycle";
import { createProjectExtensionRuntimeCatalog } from "./features/extensions/project-extension-runtime-catalog";
import type { RuntimeRecordOwner, RuntimeRecordService } from "./features/extensions/project-runtime-record-source";
import { subscribeProjectWorkspaceExtensionRefresh } from "./features/extensions/project-workspace-extension-refresh";
import type { PackMemberInstaller } from "./features/extensions/upgrade-extension-pack";
import { createHarnessRegistryService } from "./features/harnesses/harness-registry-service";
import type { EventBus } from "./features/sync/event-bus";
import type { WorkspacesRouteDeps } from "./features/workspaces/deps";
import { apiLogger } from "./lib/logger";

import type { createNativeAccount } from "./services/account/native-account";
import type { createAssetTransferService } from "./services/asset-transfer-service";
import { createExtensionInstallations } from "./services/extension-installations";
import { createExtensionService, ProjectNotFoundError } from "./services/extension-service";
import { createExtensionUpgradeService } from "./services/extension-upgrade-service";
import type { createFileService } from "./services/file-service";
import type { createProjectService } from "./services/project-service";
import type { createWorkspaceService } from "./services/workspace-service";
import { upgrade049Tools } from "./startup/upgrade-0-49-tools";

interface WireExtensionServicesInput {
  storage:
    | {
        extensionApiMode: typeof legacyExtensionApi;
        extensionStorageService: ExtensionStorageIndexService;
      }
    | {
        extensionApiMode: typeof recordsExtensionApi;
        recordStorageService: RuntimeRecordService;
        attachCatalog(catalog: ReturnType<typeof createProjectExtensionRuntimeCatalog>): void;
        resolveRecordOwner(projectId: string, extensionId: string): RuntimeRecordOwner | null;
      };
  whenQuiet?: (run: () => void) => () => void;
  accountService: Pick<ReturnType<typeof createNativeAccount>, "isExtensionManaged" | "status">;
  preferences: Parameters<typeof upgrade049Tools>[0];
  config: AppConfig["extensions"];
  projectsDBService: { get(id: string): Promise<{ id: string } | null | undefined> };
  extensionUserDataService: ReturnType<typeof createExtensionUserDataDBService>;
  recovery: Parameters<typeof createExtensionService>[0]["recovery"];
  dependencies: AppDependencies;
  eventBus: EventBus;
  extensionInstancesDBService: ReturnType<typeof createExtensionInstancesDBService>;
  extensionConnectionsDBService: Parameters<typeof createExtensionConnectionService>[0]["connectionsDBService"];
  installedExtensionSourcesDBService: ReturnType<typeof createInstalledExtensionSourcesDBService>;
  projectService: ReturnType<typeof createProjectService>;
  assetTransferService?: Pick<ReturnType<typeof createAssetTransferService>, "purgeOwner">;
  fileService: Pick<ReturnType<typeof createFileService>, "remove" | "recoverRemovals">;
  provisionWorkspacesUsingSource: (sourcePath: string) => Promise<void>;
  getProjectExtensionDeps: () => Parameters<typeof completeProjectExtensionInstallation>[0];
  /** Resolves workspace targets for harness processes and target files once the app dependencies exist. */
  getTargetDeps: () => WorkspacesRouteDeps;
  workspaceService: ReturnType<typeof createWorkspaceService>;
  storageRoot: string;
}

export const productionAppDependencies: AppDependencies = {
  createHarnessRegistry: createHarnessRegistryService,
  installExtensionSource,
};

const reportFileSecretFallback = (reason: string) =>
  apiLogger.warn(
    { event: "extension.secrets.file_fallback", reason },
    "Connection secrets are stored in mode-0600 files on this machine.",
  );

const connectionSecrets = async (input: WireExtensionServicesInput) =>
  input.dependencies.connectionSecretStore ??
  createConnectionSecretStore({ storageRoot: input.storageRoot, onFallback: reportFileSecretFallback });

const publishOAuthGrantChange = (
  eventBus: WireExtensionServicesInput["eventBus"],
  { projectId, extensionId }: { projectId: string; extensionId: string },
) =>
  eventBus.emit("extension_events", "set", {
    id: crypto.randomUUID(),
    projectId,
    extensionId,
    eventId: "pstdio.host.event.connection-oauth.changed",
  });

const createPackMemberInstaller =
  (getInstall: () => ReturnType<typeof createSingleCatalogInstaller>): PackMemberInstaller =>
  async (projectId, pack) => {
    await installExtensionPack(pack.id, (member) =>
      member === pack.id ? Promise.resolve(pack) : getInstall()(member, new AbortController().signal, projectId),
    );
  };

const createProjectCatalogInstallers = (
  input: WireExtensionServicesInput,
  extensionService: ReturnType<typeof createExtensionService>,
  extensionUpgradeService: ReturnType<typeof createExtensionUpgradeService>,
) => {
  const catalogInstallation = {
    extensionApiMode: input.storage.extensionApiMode,
    extensionService,
    extensionUpgradeService,
    installedExtensionSourcesService: input.installedExtensionSourcesDBService,
    afterInstall: (id: string, projectId: string) =>
      completeProjectExtensionInstallation(input.getProjectExtensionDeps(), projectId, id),
  };
  return {
    all: createCatalogInstaller(catalogInstallation),
    single: createSingleCatalogInstaller(catalogInstallation),
  };
};

const createInstallations = (storageRoot: string, getInstaller: () => ReturnType<typeof createCatalogInstaller>) => {
  return createExtensionInstallations({
    path: join(storageRoot, "extension-installations.json"),
    installCatalog: async (...args) => {
      await getInstaller()(...args);
    },
  });
};
const processOwnersFor = (extensionService: ReturnType<typeof createExtensionService>) =>
  createExtensionProcessOwners({
    findEnabledSource: async (projectId, extensionId) => {
      try {
        return (await extensionService.listEnabledSourcesForProject(projectId)).find(
          ({ installedSource }) => installedSource.extension_id === extensionId,
        )?.installedSource;
      } catch (error) {
        if (error instanceof ProjectNotFoundError) return undefined;
        throw error;
      }
    },
  });

export const wireAppExtensionServices = async (input: WireExtensionServicesInput) => {
  let installCatalog: ReturnType<typeof createCatalogInstaller>;
  let installSingleCatalog: ReturnType<typeof createSingleCatalogInstaller>;
  const extensionInstallations = createInstallations(input.storageRoot, () => installCatalog);
  let refreshInstalledExtensionProcesses: (
    sourcePath?: string,
    validatedSource?: LoadedExtensionSnapshot,
  ) => Promise<void> = async () => {};
  const refreshInstalledSources = async (sourcePath?: string, validatedSource?: LoadedExtensionSnapshot) => {
    harnessRegistry.invalidate();
    await refreshInstalledExtensionProcesses(sourcePath, validatedSource);
  };
  const extensionService = createExtensionService({
    extensionApiMode: input.storage.extensionApiMode,
    isProjectExtensionManaged: input.accountService.isExtensionManaged,
    extensionInstancesService: input.extensionInstancesDBService,
    installedExtensionSourcesService: input.installedExtensionSourcesDBService,
    extensionUserDataService: input.extensionUserDataService,
    removeWithCredentials: (projectId, extensionId, remove): Promise<void> =>
      extensionProcessEnvironment.revoke(projectId, extensionId, remove),
    recovery: input.recovery,
    fileService: input.fileService,
    assetTransferService: input.assetTransferService,
    eventBus: input.eventBus,
    onInstalledSourcesChanged: refreshInstalledSources,
    projectService: input.projectService,
    validateResourcePrefixes: (projectId, source) =>
      extensionRuntimeCatalog.validateResourcePrefixes(projectId, source),
  });
  const releasePrefetch = createExtensionReleasePrefetcher(input.whenQuiet);
  const extensionUpgradeService = createExtensionUpgradeService({
    extensionApiMode: input.storage.extensionApiMode,
    extensionService,
    installExtensionSource: input.dependencies.installExtensionSource,
    release: input.config.release,
    prefetchRegistryRelease: releasePrefetch.prefetch,
    installPackMembers: createPackMemberInstaller(() => installSingleCatalog),
    workspaceService: input.workspaceService,
  });
  ({ all: installCatalog, single: installSingleCatalog } = createProjectCatalogInstallers(
    input,
    extensionService,
    extensionUpgradeService,
  ));

  const extensionRuntimeCatalog = createProjectExtensionRuntimeCatalog({
    ...input.storage,
    extensionService,
    projectService: input.projectService,
    workspaceService: input.workspaceService,
  });
  if ("attachCatalog" in input.storage) input.storage.attachCatalog(extensionRuntimeCatalog);
  const extensionConnectionService = createExtensionConnectionService({
    connectionsDBService: input.extensionConnectionsDBService,
    secretStore: await connectionSecrets(input),
    onOAuthGrantChanged: (key) => publishOAuthGrantChange(input.eventBus, key),
    oauthOwner: async () => {
      const { login, signInRequired } = await input.accountService.status();
      if (signInRequired) throw new Error("Sign in to Prompt Studio to use this connection.");
      return login ? JSON.stringify([login.managerOrigin, login.accountId]) : "local";
    },
    getContribution: async ({ projectId, extensionId, connectionId }) => {
      const snapshot = await extensionRuntimeCatalog.get(projectId);
      return snapshot.runtime.connections.find(
        (record) => record.extensionId === extensionId && record.localId === connectionId,
      )?.contribution;
    },
    isExtensionInstalled: async (projectId, extensionId) => {
      if (projectId === null)
        return (await input.installedExtensionSourcesDBService.list()).some(
          (source) => source.extension_id === extensionId,
        );
      return (await extensionService.listProjectExtensionInstances(projectId)).some(
        ({ installedSource }) => installedSource.extension_id === extensionId,
      );
    },
    onCleanupError: (error, context) =>
      apiLogger.error(
        { err: error, event: "extension.connection_cleanup.deferred", ...context },
        "Extension connection cleanup will retry at startup",
      ),
    onRequestComplete: (audit) =>
      apiLogger.info(
        {
          connection_id: audit.connectionId,
          duration_ms: Math.round(audit.durationMs),
          error: audit.error,
          event: "extension.connection.request.completed",
          extension_id: audit.extensionId,
          method: audit.method,
          path: audit.path,
          project_id: audit.projectId,
          response_bytes: audit.responseBytes,
          status: audit.status,
          success: audit.ok,
        },
        "Extension connection request completed",
      ),
  });
  const extensionProcessEnvironment = createProcessEnvironmentPermissions({
    extensionApiMode: input.storage.extensionApiMode,
    releaseRegistry: extensionUpgradeService.registry,
    path: join(input.storageRoot, "extension-process-environment.json"),
    findSource: async (projectId, extensionId, enabledOnly) => {
      try {
        const matching = (await extensionService.listProjectExtensionInstances(projectId)).filter(
          (record) => record.installedSource.extension_id === extensionId && hasInstalledSource(record),
        );
        return (
          matching.find(({ instance }) => instance.enabled)?.installedSource ??
          (enabledOnly ? undefined : matching[0]?.installedSource)
        );
      } catch (error) {
        // An unknown project has no extension to grant for.
        if (error instanceof ProjectNotFoundError) return undefined;
        throw error;
      }
    },
  });
  const extensionProcessOwners = processOwnersFor(extensionService);
  // Disable, removal and changed source content all reach the catalog as invalidations.
  const unsubscribeProcessOwners = extensionRuntimeCatalog.subscribeInvalidation((invalidation) => {
    void extensionProcessOwners.reconcile(invalidation.sourcePath ? undefined : invalidation.projectId);
  });
  const unsubscribeProcessOwnerEvents = input.eventBus.subscribe((event) => {
    const row = event.data as { id?: unknown; enabled?: unknown } | null;
    if (typeof row?.id !== "string") return;
    if (event.table === "projects") void extensionProcessOwners.reconcile(row.id);
    if (event.table === "extension_instances" && (event.op === "delete" || row.enabled === false))
      void extensionProcessOwners.retireInstance(row.id);
  });
  if (process.env.PSTDIO_EXTENSION_PROCESS_ENV)
    apiLogger.warn(
      { event: "extensions.process_environment.legacy_variable" },
      "PSTDIO_EXTENSION_PROCESS_ENV is no longer read. Enter credentials in the extension's settings.",
    );
  const harnessRegistry = input.dependencies.createHarnessRegistry({
    extensionApiMode: input.storage.extensionApiMode,
    installedExtensionSourcesService: input.installedExtensionSourcesDBService,
    extensionRuntimeCatalog,
    createConnectionsApi: (scope) => createExtensionConnectionsApi(extensionConnectionService, scope),
    processEnvironment: extensionProcessEnvironment,
    targets: createExtensionTargets(input.getTargetDeps),
  });
  // Upgrade the old sources once, before watchers and the project catalog start preparing them.
  await upgrade049Tools(
    input.preferences,
    input.installedExtensionSourcesDBService,
    extensionUpgradeService,
    input.storage.extensionApiMode,
  ).catch((err) =>
    apiLogger.warn({ err, event: "extensions.upgrade_0_49.pending" }, "First-party tool upgrade will retry on restart"),
  );
  const extensionRuntime = createInstalledExtensionRuntime({
    extensionApiMode: input.storage.extensionApiMode,
    whenQuiet: input.whenQuiet,
    eventBus: input.eventBus,
    extensionService,
    harnessRegistry,
    installedExtensionSourcesService: input.installedExtensionSourcesDBService,
    projectRuntimeCatalog: extensionRuntimeCatalog,
    projectService: input.projectService,
    provisionWorkspacesUsingSource: input.provisionWorkspacesUsingSource,
    workspaceService: input.workspaceService,
    webviewBuilds: input.config.buildWebviews,
  });
  refreshInstalledExtensionProcesses = extensionRuntime.refresh;
  const unsubscribeProjectWorkspaceRefresh = subscribeProjectWorkspaceExtensionRefresh({
    eventBus: input.eventBus,
    invalidate: extensionRuntimeCatalog.invalidate,
    refreshWatchers: () => extensionRuntime.refreshWatchers(),
    onError: (err) =>
      apiLogger.error(
        { err, event: "extensions.repo_link_refresh.error" },
        "Failed to refresh extensions after repo link change",
      ),
  });
  const unsubscribeEnablementInvalidation = subscribeExtensionEnablementInvalidation({
    eventBus: input.eventBus,
    invalidate: extensionRuntimeCatalog.invalidate,
  });
  // Check persisted membership directly. A project may temporarily be hidden
  // by a provisioning lock even while its data and credentials are still live.
  const projects = input.projectsDBService;
  const extensionStartup = waitForExtensionStartup([
    extensionRuntime.ready,
    extensionConnectionService.reconcile(),
    extensionProcessEnvironment.reconcile(async (id) => Boolean(await projects.get(id))),
  ]);

  return {
    extensionInstallations,
    extensionStartup,
    extensionRuntime: createAppExtensionRuntime(extensionRuntime, extensionRuntimeCatalog),
    extensionRuntimeCatalog,
    extensionConnectionService,
    extensionProcessEnvironment,
    extensionProcessOwners,
    extensionService,
    extensionUpgradeService,
    harnessRegistry,
    unsubscribeExtensionEvents: () => {
      releasePrefetch.dispose();
      unsubscribeProjectWorkspaceRefresh();
      unsubscribeEnablementInvalidation();
      unsubscribeProcessOwners();
      unsubscribeProcessOwnerEvents();
    },
  };
};
