import { hostname } from "node:os";
import { join } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import { createStoragePositions } from "pst-api-contracts";
import { legacyExtensionApi } from "pst-api-contracts/extension-host";
import { ensureStorageRoot } from "pst-storage";
import type { AppDependencies, CreateAppInput } from "./app-contracts";
import { createAppDatabaseServices, type openAppDatabase, upgradeAppStorage } from "./app-database";
import { createAppPersonalHistory, createAppSettingsService, createCoreDomainServices } from "./app-domain-services";
import { productionAppDependencies, wireAppExtensionServices } from "./app-extension-services";
import { createAppHistoryLifetime } from "./app-history-lifetime";
import { createAppNativeDocuments } from "./app-native-documents";
import { registerApi } from "./app-routing";
import {
  closeAppDatabase,
  createAppTerminalSupervisor,
  startAppArtifactMountWatch,
  startAppDeadRowCleanup,
  startAppExtensionScheduler,
  startAppLifecycle,
} from "./app-runtime";
import { createRuntimeRouteDeps } from "./app-runtime-control";
import { createAppSessionQueue, createAppSessions } from "./app-sessions";
import { createAppSkillService } from "./app-skills";
import { registerBenchmarkCounters } from "./benchmark-counters";
import { createAutomationService } from "./features/automation/automation-service";
import type { RouteDeps } from "./features/deps";
import { createArtifactMountWriteLedger } from "./features/extensions/artifact-mount-watch/write-ledger";
import { provisionWorkspacesUsingSource } from "./features/extensions/extension-skill-cleanup";
import { createExtensionWebviewAccess } from "./features/extensions/extension-webview-access";
import { createInvocationAuthority } from "./features/invocation-authority/authority";
import { runtimeOperationOrigin } from "./features/performance/operation-origin";
import { listBlockedProjectFolders } from "./features/runtime/folder-access";
import type { RuntimeRouteDeps } from "./features/runtime/routes";
import { RuntimeAdmission } from "./features/runtime/runtime-admission";
import { deliverIdleFollowUp } from "./features/sessions/idle-turn";
import { createSessionImportService } from "./features/sessions/imports/service";
import { EventBus } from "./features/sync/event-bus";
import { startNotificationWakeTimer } from "./notification-wake-timer";
import { createRequestQuietPeriod } from "./request-quiet-period";
import { createAppAccount } from "./services/account/app-account";
import { nativeAccountFile } from "./services/account/native-account";
import { withPrivateWorkspaceRoot } from "./services/account/private-project-location";
import { createPersonalIdentity } from "./services/personal-history/identity";
import { createSessionLogFiles } from "./services/personal-history/log-files";
import { createProjectWork } from "./services/project-work";
import { createWorkspaceCapacityService } from "./services/workspace-capacity-service";
import type { AppBindings } from "./types";

// A runtime accepts its token and its own browser session secret as bearer credentials.
const apiSecurity = (host: CreateAppInput["host"], runtime: RuntimeRouteDeps | undefined) => {
  if (runtime)
    return { token: runtime.host.token, origin: runtime.host.origin, browserSessions: runtime.browserSessions };
  return host.kind === "standalone" && host.token ? { token: host.token } : undefined;
};

export const registerAppRuntime = (
  app: OpenAPIHono<AppBindings>,
  deps: RouteDeps,
  input: CreateAppInput,
  runtime: Parameters<typeof createRuntimeRouteDeps>[0],
) => {
  const hostDeps = createRuntimeRouteDeps(runtime);
  const runtimeDeps = hostDeps && { ...hostDeps, blockedFolders: () => listBlockedProjectFolders(deps) };
  if (runtimeDeps) deps.runtime = runtimeDeps;
  registerApi(app, deps, {
    security: apiSecurity(input.host, runtimeDeps),
    terminalOrigins: input.config.transport.terminalOrigins,
  });
};

export const localDevice = (environmentId: string) => ({
  deviceId: environmentId,
  get deviceName() {
    return hostname();
  },
});
const extensionApiMode = legacyExtensionApi;

const createCoreWithAccount = async (
  config: CreateAppInput["config"],
  environmentId: string,
  input: Parameters<typeof createCoreDomainServices>[0],
) => {
  const accountFile = nativeAccountFile(config.database.path, input.storageRoot, config.accountFile);
  const core = createCoreDomainServices({
    ...input,
    withLocalWorkspaceRoot: (root, bind) => withPrivateWorkspaceRoot(accountFile, root, bind),
  });
  await core.fileService.recoverRemovals();

  const account = createAppAccount(config, input.dbs.environmentDBService, core.projectService, core.workspaceService);
  await account.accountService.restoreLocalRemovalBarrier(environmentId, (id) => {
    core.projectService.work.suspend(id);
    core.projectService.work.hide(id);
  });
  return { core, account };
};

export const createAppTransport = (input: CreateAppInput) => {
  const runtimeHost = input.host.kind === "runtime" ? input.host.runtime : undefined;
  const app = new OpenAPIHono<AppBindings>();
  const requestQuietPeriod = createRequestQuietPeriod();
  app.use("*", requestQuietPeriod.observe);
  app.use("*", runtimeOperationOrigin);

  const storageRoot = input.config.storage.root;

  const eventBus = new EventBus({ bufferSize: input.config.sync.eventBufferSize, desktopKey: runtimeHost?.token });
  return { runtimeHost, app, requestQuietPeriod, storageRoot, eventBus };
};

type LegacyRouteDeps = RouteDeps &
  Required<Pick<RouteDeps, "boardViewsService" | "extensionStorageService" | "extensionResourceSequencesService">> & {
    activityEventsService: ReturnType<typeof createAppDatabaseServices>["activityEventsDBService"];
  };
export const buildApp = async (
  input: CreateAppInput,
  dependencies: AppDependencies = productionAppDependencies,
  database: Awaited<ReturnType<typeof openAppDatabase>>,
) => {
  const { db, close: closeDb } = database;
  const { runtimeHost, app, requestQuietPeriod, storageRoot, eventBus } = createAppTransport(input);
  ensureStorageRoot(storageRoot);
  const work = createProjectWork();
  let historyLifetime: ReturnType<typeof createAppHistoryLifetime> | undefined;
  try {
    const dbs = createAppDatabaseServices(
      db,
      database.path === ":memory:" ? storageRoot : database.path,
      work,
      eventBus,
    );
    const { environmentId } = await dbs.environmentDBService.get();
    const storagePositions = createStoragePositions(environmentId);
    await upgradeAppStorage(dbs.extensionStorageDBService);

    const artifactMountWrites = createArtifactMountWriteLedger();

    const sessionQueueEntriesService = createAppSessionQueue(dbs, eventBus, (id) => sessions.deliverIdleTurn(id));
    const { core, account } = await createCoreWithAccount(input.config, environmentId, {
      projectWork: work,
      getCommandDeps: () => deps,
      db,
      dbs,
      eventBus,
      storageRoot,
    });
    const { fileService, notificationService, projectService, workspaceSessionService, workspaceService } = core;
    const personalOwners = createAppHistoryLifetime(account.accountService);
    historyLifetime = personalOwners;
    const identity = personalOwners.ownIdentity(
      createPersonalIdentity({ account: account.accountService, eventBus, changed: () => {} }),
    );

    let deps!: LegacyRouteDeps;
    const {
      extensionRuntime,
      extensionStartup,
      extensionRuntimeCatalog,
      unsubscribeExtensionEvents,
      ...extensionDeps
    } = await wireAppExtensionServices({
      storage: { extensionApiMode, extensionStorageService: dbs.extensionStorageDBService },
      accountService: account.accountService,
      preferences: dbs.preferencesDBService,
      config: input.config.extensions,
      whenQuiet: requestQuietPeriod.whenQuiet,
      projectsDBService: dbs.projectsDBService,
      recovery: dbs.extensionStorageDBService.recovery,
      extensionUserDataService: dbs.extensionUserDataService,
      dependencies,
      eventBus,
      extensionInstancesDBService: dbs.extensionInstancesDBService,
      extensionConnectionsDBService: dbs.extensionConnectionsDBService,
      installedExtensionSourcesDBService: dbs.installedExtensionSourcesDBService,
      projectService,
      provisionWorkspacesUsingSource: (sourcePath) => provisionWorkspacesUsingSource(deps, sourcePath),
      getProjectExtensionDeps: () => deps,
      fileService,
      assetTransferService: core.assetTransferService,
      getTargetDeps: () => deps,
      workspaceService,
      storageRoot,
    });
    const skillService = createAppSkillService({
      extensionApiMode,
      legacy: {
        eventBus,
        extensionRuntimeCatalog,
        extensionSkillPreferencesDBService: dbs.extensionSkillPreferencesDBService,
        fileService,
        skillsDBService: dbs.skillsDBService,
      },
    });

    const automationService = createAutomationService({
      automationDBService: dbs.automationDBService,
      getCommandDeps: () => deps,
      maxRunsPerMinute: input.config.automation.runsPerMinute,
      projectWork: work,
    });

    const admission = new RuntimeAdmission();
    const sessions = createAppSessions({
      admission,
      sessionsDBService: dbs.sessionsDBService,
      eventBus,
      deps: () => deps,
    });
    const { sessionQueueLifecycle, sessionService } = sessions;
    const settingsService = await createAppSettingsService({
      eventBus,
      settingsDb: dbs.settingsDBService,
      onCapacityAvailable: () => sessions.drainSessionQueue(),
    });

    const workspaceCapacityService = createWorkspaceCapacityService({
      path: join(storageRoot, "device-workspace-capacity.json"),
      deviceId: environmentId,
      activeWorkspaceIds: workspaceSessionService.activeWorkspaceIds,
      onCapacityAvailable: () => sessions.drainSessionQueue(),
    });
    const terminalSupervisor = createAppTerminalSupervisor(admission);

    const { nativeDocuments, textEditing } = createAppNativeDocuments(
      environmentId,
      account.accountService,
      () => deps,
      dbs.extensionStorageDBService,
      extensionRuntimeCatalog,
      work,
    );

    deps = {
      extensionApiMode,
      ...core,
      invocationAuthority: createInvocationAuthority(environmentId),
      personalHistoryService: personalOwners.ownHistory(
        createAppPersonalHistory(dbs.extensionStorageDBService, {
          identity,
          projects: projectService,
          logs: createSessionLogFiles(storageRoot),
        }),
      ),
      accountService: account.accountService,
      environmentService: dbs.environmentDBService,
      storagePositions,
      artifactMountWrites,
      resourceLinksService: dbs.resourceLinksDBService,
      extensionResourceSequencesService: dbs.extensionResourceSequencesDBService,
      projectInfoService: dbs.projectInfoDBService,
      extensionWebviewAccess: createExtensionWebviewAccess(),
      readiness: { database: true, storage: true },
      eventBus,
      automationService,
      sessionQueueEntriesService,
      sessionQueueLifecycle,
      sessionService,
      sessionImports: createSessionImportService(
        { sessionService, fileService, projectService, workspaceService },
        join(storageRoot, "session-imports"),
      ),
      settingsService,
      localDevice: localDevice(environmentId),
      workspaceCapacityService,
      skillService,
      boardViewsService: dbs.boardViewsDBService,
      nativeDocuments,
      textEditing,
      installedExtensionSourcesService: dbs.installedExtensionSourcesDBService,
      ...extensionDeps,
      extensionRuntimeCatalog,
      webviewPreferencesDBService: dbs.webviewPreferencesDBService,
      extensionSettingsDBService: dbs.extensionSettingsDBService,
      preferencesDBService: dbs.preferencesDBService,
      extensionStorageService: dbs.extensionStorageDBService,
      activityEventsService: dbs.activityEventsDBService,
      ensureExtensionWebviews: extensionRuntime.ensureWebviews,
      terminal: terminalSupervisor.api,
    };

    await deps.nativeDocuments.recover();
    await automationService.recoverInterruptedRuns();

    const extensionScheduler = startAppExtensionScheduler(deps, projectService, storageRoot, admission);
    const artifactMountWatch = startAppArtifactMountWatch(deps, projectService);
    const notificationWakeTimer = startNotificationWakeTimer(notificationService);
    let stopDeadRowCleanup = async () => {};

    try {
      registerBenchmarkCounters(app, db, runtimeHost);
      registerAppRuntime(app, deps, input, {
        admission,
        extensionScheduler,
        host: runtimeHost,
        sessionService,
        terminalSupervisor,
      });

      sessions.connectQueueDrain();
      sessions.connectIdleTurn((sessionId) => deliverIdleFollowUp(deps, sessionId));

      const { close, startupSettled } = await startAppLifecycle({
        deps,
        closeSessionHooks: sessions.closeHooks,
        notificationWakeTimer,
        stopDeadRowCleanup: () => stopDeadRowCleanup(),
        unsubscribeExtensionEvents,
        extensionRuntime,
        extensionStartup,
        extensionScheduler,
        artifactMountWatch,
        automationService,
        terminalSupervisor,
        closeDb: () => closeAppDatabase(deps, closeDb),
        closeAccount: personalOwners.close,
      });
      const connected = await account.connectAccountRelay({ app, close, deps, eventBus });
      stopDeadRowCleanup = await startAppDeadRowCleanup(database, requestQuietPeriod.isQuiet);
      return { ...connected, extensionsReady: extensionStartup, startupSettled };
    } catch (error) {
      // createApp closes the database on a failed startup; the cleanup must not outlive it.
      await stopDeadRowCleanup();
      throw error;
    }
  } catch (error) {
    const [cleanup] = await Promise.allSettled([historyLifetime?.close()]);
    if (cleanup?.status === "rejected")
      throw new AggregateError([error, cleanup.reason], "App startup and personal history cleanup failed");
    throw error;
  }
};
