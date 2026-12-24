import { hostname } from "node:os";
import { join } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import { createStoragePositions } from "pst-api-contracts";
import { ensureStorageRoot } from "pst-storage";
import type { AppDependencies, CreateAppInput } from "./app-contracts";
import { createAppDatabaseServices, type openAppDatabase, upgradeAppStorage } from "./app-database";
import { createAppPersonalHistory, createAppSettingsService, createCoreDomainServices } from "./app-domain-services";
import { productionAppDependencies, wireAppExtensionServices } from "./app-extension-services";
import { registerApi } from "./app-routing";
import {
  closeAppDatabase,
  createAppTerminalSupervisor,
  startAppArtifactMountWatch,
  startAppDeadRowCleanup,
  startAppExtensionScheduler,
  startAppLifecycle,
  startNotificationWakeTimer,
} from "./app-runtime";
import { createRuntimeRouteDeps } from "./app-runtime-control";
import { createAppSessions } from "./app-sessions";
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
import { createRequestQuietPeriod } from "./request-quiet-period";
import { createAppAccount } from "./services/account/app-account";
import { nativeAccountFile } from "./services/account/native-account";
import { withPrivateWorkspaceRoot } from "./services/account/private-project-location";
import { createNativeDocumentService } from "./services/native-documents/documents";
import { loadNativeMarkdownFile, saveNativeMarkdownFile } from "./services/native-documents/file-source";
import { resolveNativeTextAccess } from "./services/native-documents/source-access";
import { initializeNativeSource } from "./services/native-documents/source-binding";
import { createSessionLogFiles } from "./services/personal-history/log-files";
import { createProjectWork } from "./services/project-work";
import { createSessionQueueService } from "./services/session-queue-service";
import { createSkillService } from "./services/skill-service";
import { createTextEditingService } from "./services/text-editing/service";
import { createWorkspaceCapacityService } from "./services/workspace-capacity-service";
import type { AppBindings } from "./types";

// A runtime accepts its token and its own browser session secret as bearer credentials.
const apiSecurity = (host: CreateAppInput["host"], runtime: RuntimeRouteDeps | undefined) => {
  if (runtime)
    return { token: runtime.host.token, origin: runtime.host.origin, browserSessions: runtime.browserSessions };
  return host.kind === "standalone" && host.token ? { token: host.token } : undefined;
};

const createAppSessionQueue = (
  dbs: ReturnType<typeof createAppDatabaseServices>,
  eventBus: EventBus,
  deliver: (id: string) => Promise<void>,
) =>
  createSessionQueueService(dbs.sessionQueueEntriesDBService, async (id) => {
    const session = await dbs.sessionsDBService.update(id, {});
    if (session) eventBus.emit("sessions", "set", session);
    // Not awaited: queue changes can hold the scheduling lock that delivery also takes.
    void deliver(id);
  });

const registerAppRuntime = (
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

const nativePresenceIdentity = async (account: ReturnType<typeof createAppAccount>["accountService"]) => {
  const { login } = await account.status();
  return { label: (login?.email ?? "Local editor").slice(0, 64), deviceName: hostname().slice(0, 64) };
};

const createAppNativeDocuments = (
  deviceId: string,
  account: ReturnType<typeof createAppAccount>["accountService"],
  getDeps: () => RouteDeps,
  storage: RouteDeps["extensionStorageService"],
  catalog: RouteDeps["extensionRuntimeCatalog"],
  projectWork: ReturnType<typeof createProjectWork>,
) => {
  const nativeDocuments = createNativeDocumentService({
    deviceId,
    projectWork,
    presenceIdentity: () => nativePresenceIdentity(account),
    catalog,
    storage,
    load: (input) => loadNativeMarkdownFile(getDeps(), input),
    access: (input) => resolveNativeTextAccess(getDeps(), input),
    initialize: (loaded) => initializeNativeSource(getDeps(), loaded),
    save: (input) => saveNativeMarkdownFile(getDeps(), input),
  });
  return {
    nativeDocuments,
    textEditing: createTextEditingService({
      documents: nativeDocuments,
      access: (input) => resolveNativeTextAccess(getDeps(), input),
      catalog,
    }),
  };
};

const createAccountWithRemovalBarrier = async (
  config: CreateAppInput["config"],
  environment: RouteDeps["environmentService"],
  projects: RouteDeps["projectService"],
  workspaces: RouteDeps["workspaceService"],
  environmentId: string,
) => {
  const account = createAppAccount(config, environment, projects, workspaces);
  await account.accountService.restoreLocalRemovalBarrier(environmentId, (id) => {
    projects.work.suspend(id);
    projects.work.hide(id);
  });
  return account;
};

export const buildApp = async (
  input: CreateAppInput,
  dependencies: AppDependencies = productionAppDependencies,
  database: Awaited<ReturnType<typeof openAppDatabase>>,
) => {
  const { db, close: closeDb } = database;
  const runtimeHost = input.host.kind === "runtime" ? input.host.runtime : undefined;
  const app = new OpenAPIHono<AppBindings>();
  const requestQuietPeriod = createRequestQuietPeriod();
  app.use("*", requestQuietPeriod.observe);
  app.use("*", runtimeOperationOrigin);

  const storageRoot = input.config.storage.root;
  ensureStorageRoot(storageRoot);

  const eventBus = new EventBus({ bufferSize: input.config.sync.eventBufferSize, desktopKey: runtimeHost?.token });
  const work = createProjectWork();
  const dbs = createAppDatabaseServices(db, database.path === ":memory:" ? storageRoot : database.path, work, eventBus);
  const { environmentId } = await dbs.environmentDBService.get();
  const storagePositions = createStoragePositions(environmentId);
  const {
    activityEventsDBService,
    automationDBService,
    extensionConnectionsDBService,
    extensionInstancesDBService,
    extensionSettingsDBService,
    extensionSkillPreferencesDBService,
    extensionStorageDBService,
    installedExtensionSourcesDBService,
    boardViewsDBService,
    sessionsDBService,
    settingsDBService,
    skillsDBService,
  } = dbs;
  await upgradeAppStorage(extensionStorageDBService);

  const artifactMountWrites = createArtifactMountWriteLedger();

  const sessionQueueEntriesService = createAppSessionQueue(dbs, eventBus, (id) => sessions.deliverIdleTurn(id));
  const accountFile = nativeAccountFile(input.config.database.path, storageRoot, input.config.accountFile);
  const core = createCoreDomainServices({
    withLocalWorkspaceRoot: (root, bind) => withPrivateWorkspaceRoot(accountFile, root, bind),
    projectWork: work,
    getCommandDeps: () => deps,
    db,
    dbs,
    eventBus,
    storageRoot,
  });
  const { fileService, notificationService, projectService, workspaceSessionService, workspaceService } = core;
  await fileService.recoverRemovals();
  const account = await createAccountWithRemovalBarrier(
    input.config,
    dbs.environmentDBService,
    projectService,
    workspaceService,
    environmentId,
  );

  let deps!: RouteDeps;
  const { extensionRuntime, extensionStartup, extensionRuntimeCatalog, unsubscribeExtensionEvents, ...extensionDeps } =
    await wireAppExtensionServices({
      accountService: account.accountService,
      preferences: dbs.preferencesDBService,
      config: input.config.extensions,
      whenQuiet: requestQuietPeriod.whenQuiet,
      db,
      dependencies,
      eventBus,
      extensionInstancesDBService,
      extensionStorageDBService,
      extensionConnectionsDBService,
      installedExtensionSourcesDBService,
      projectService,
      provisionWorkspacesUsingSource: (sourcePath) => provisionWorkspacesUsingSource(deps, sourcePath),
      getProjectExtensionDeps: () => deps,
      fileService,
      assetTransferService: core.assetTransferService,
      getTargetDeps: () => deps,
      workspaceService,
      storageRoot,
    });
  const skillService = createSkillService({
    eventBus,
    extensionRuntimeCatalog,
    extensionSkillPreferencesDBService,
    fileService,
    skillsDBService,
  });

  const automationService = createAutomationService({
    automationDBService,
    getCommandDeps: () => deps,
    maxRunsPerMinute: input.config.automation.runsPerMinute,
    projectWork: work,
  });

  const admission = new RuntimeAdmission();
  const sessions = createAppSessions({ admission, sessionsDBService, eventBus, deps: () => deps });
  const { sessionQueueLifecycle, sessionService } = sessions;
  const settingsService = await createAppSettingsService({
    eventBus,
    settingsDb: settingsDBService,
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
    extensionStorageDBService,
    extensionRuntimeCatalog,
    work,
  );

  deps = {
    ...core,
    invocationAuthority: createInvocationAuthority(environmentId),
    personalHistoryService: createAppPersonalHistory(extensionStorageDBService, {
      eventBus,
      account: account.accountService,
      projects: projectService,
      logs: createSessionLogFiles(storageRoot),
    }),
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
    localDevice: {
      deviceId: environmentId,
      get deviceName() {
        return hostname();
      },
    },
    workspaceCapacityService,
    skillService,
    boardViewsService: boardViewsDBService,
    nativeDocuments,
    textEditing,
    installedExtensionSourcesService: installedExtensionSourcesDBService,
    ...extensionDeps,
    extensionRuntimeCatalog,
    webviewPreferencesDBService: dbs.webviewPreferencesDBService,
    extensionSettingsDBService,
    preferencesDBService: dbs.preferencesDBService,
    extensionStorageService: extensionStorageDBService,
    activityEventsService: activityEventsDBService,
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
    });
    const connected = await account.connectAccountRelay({ app, close, deps, eventBus });
    stopDeadRowCleanup = startAppDeadRowCleanup(database, requestQuietPeriod.isQuiet);
    return { ...connected, extensionsReady: extensionStartup, startupSettled };
  } catch (error) {
    // createApp closes the database on a failed startup; the cleanup must not outlive it.
    await stopDeadRowCleanup();
    throw error;
  }
};
