import { lstatSync } from "node:fs";
import { join, resolve } from "node:path";
import { createStoragePositions } from "pst-api-contracts";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { sqliteMarkerName } from "pst-db/provider";
import { resolvePstHome } from "pst-paths";
import type { AppDependencies, CreateAppInput } from "./app-contracts";
import { productionAppDependencies, wireAppExtensionServices } from "./app-extension-services";
import { createAppNativeDocuments } from "./app-native-documents";
import {
  createAppTerminalSupervisor,
  startAppArtifactMountWatch,
  startAppExtensionScheduler,
  startAppLifecycle,
} from "./app-runtime";
import { createAppTransport, localDevice, registerAppRuntime } from "./app-services";
import { createAppSkillService } from "./app-skills";
import type { RouteDeps } from "./features/deps";
import { createArtifactMountWriteLedger } from "./features/extensions/artifact-mount-watch/write-ledger";
import { provisionWorkspacesUsingSource } from "./features/extensions/extension-skill-cleanup";
import { createExtensionWebviewAccess } from "./features/extensions/extension-webview-access";
import { createInvocationAuthority } from "./features/invocation-authority/authority";
import { deliverIdleFollowUp } from "./features/sessions/idle-turn";
import { createSessionImportService } from "./features/sessions/imports/service";
import { logSqliteSwitchPhase, logStartupPhase } from "./lib/startup-phase";
import { startNotificationWakeTimer } from "./notification-wake-timer";
import { openSqliteAppHost } from "./open-sqlite-app-host";
import { createSqliteAppLifetime } from "./sqlite-app-lifetime";

// Extension discovery uses the process home. A database-only override must never
// pair an empty experimental database with the released app's files and login.
const requireDedicatedHome = (config: CreateAppInput["config"]) => {
  const home = resolvePstHome();
  const storage = join(home, "storage");
  const account = join(home, "native-account.json");
  if (
    resolve(config.database.path) !== join(home, "pstdio.db") ||
    resolve(config.storage.root) !== storage ||
    (config.accountFile && resolve(config.accountFile) !== account) ||
    [storage, account, join(home, "records")].some((path) =>
      lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink(),
    )
  )
    throw new Error("Experimental SQLite requires a dedicated home for its database, storage and account.");
};

export const buildSqliteApp = async (
  input: CreateAppInput,
  dependencies: AppDependencies = productionAppDependencies,
) => {
  requireDedicatedHome(input.config);
  const home = resolvePstHome();
  // Only resume an already committed switch. An opt-in flag alone must
  // never turn opening an existing PGlite home into permission to convert it.
  if (
    !lstatSync(join(home, sqliteMarkerName), { throwIfNoEntry: false }) &&
    lstatSync(join(home, "pstdio.db.lock"), { throwIfNoEntry: false })?.isDirectory() &&
    lstatSync(join(home, "pstdio.db.lock", "sqlite-upgrade.json"), { throwIfNoEntry: false })
  ) {
    const { resumeSqliteSwitch } = await import("pst-db");
    await resumeSqliteSwitch({ home }, logSqliteSwitchPhase);
  }
  const { app, runtimeHost, storageRoot, requestQuietPeriod, eventBus } = createAppTransport(input);
  let deps!: RouteDeps;
  const getDeps = () => deps;
  const host = await openSqliteAppHost({ ...input, eventBus, getCommandDeps: getDeps });
  const { state, deviceId, domain, account, sessions } = host;
  const { projectService, workspaceService, fileService, sessionService, automationService } = domain;
  const { stops, failed } = createSqliteAppLifetime("API", host.close);
  try {
    logStartupPhase("database_migrated");
    const { extensionRuntime, extensionStartup, extensionRuntimeCatalog, unsubscribeExtensionEvents, ...extensions } =
      await wireAppExtensionServices({
        ...state.extensionBindings,
        eventBus,
        storageRoot,
        dependencies,
        projectService,
        workspaceService,
        fileService,
        config: input.config.extensions,
        whenQuiet: requestQuietPeriod.whenQuiet,
        accountService: account.accountService,
        provisionWorkspacesUsingSource: (sourcePath) => provisionWorkspacesUsingSource(deps, sourcePath),
        getProjectExtensionDeps: getDeps,
        getTargetDeps: getDeps,
      });
    stops.push(
      extensionRuntime.dispose,
      () => extensions.harnessRegistry.dispose(),
      () => extensions.extensionProcessOwners.dispose(),
      () => extensions.extensionInstallations.dispose(),
      unsubscribeExtensionEvents,
    );
    const terminalSupervisor = createAppTerminalSupervisor(host.admission);
    stops.push(() => terminalSupervisor.dispose());
    const skillService = createAppSkillService({
      extensionApiMode: recordsExtensionApi,
      records: {
        records: state.manager.records,
        preferences: state.manager.core.preferences,
        catalog: extensionRuntimeCatalog,
        readSource: extensions.extensionService.getProjectExtensionInstance,
        eventBus,
      },
    });
    stops.push(skillService.close);
    const { nativeDocuments, textEditing } = createAppNativeDocuments(
      deviceId,
      account.accountService,
      getDeps,
      { fields: host.nativeFields, records: state.manager.records },
      extensionRuntimeCatalog,
      projectService.work,
    );
    stops.push(nativeDocuments.dispose, textEditing.dispose);
    const sessionImports = createSessionImportService(
      { sessionService, fileService, projectService, workspaceService },
      join(storageRoot, "session-imports"),
    );
    stops.push(sessionImports.close);
    deps = {
      ...domain,
      ...extensions,
      extensionApiMode: recordsExtensionApi,
      invocationAuthority: createInvocationAuthority(deviceId),
      storagePositions: createStoragePositions(deviceId),
      artifactMountWrites: createArtifactMountWriteLedger(),
      extensionWebviewAccess: createExtensionWebviewAccess(),
      readiness: { database: true, storage: true },
      eventBus,
      sessionImports,
      localDevice: localDevice(deviceId),
      skillService,
      nativeDocuments,
      textEditing,
      installedExtensionSourcesService: state.app.installedExtensionSourcesDBService,
      extensionRuntimeCatalog,
      webviewPreferencesDBService: state.app.webviewPreferencesDBService,
      extensionSettingsDBService: state.app.extensionSettingsDBService,
      preferencesDBService: state.app.preferencesDBService,
      ensureExtensionWebviews: extensionRuntime.ensureWebviews,
      terminal: terminalSupervisor.api,
    };
    await nativeDocuments.recover();
    await automationService.recoverInterruptedRuns();
    const extensionScheduler = startAppExtensionScheduler(deps, projectService, storageRoot, host.admission);
    stops.push(() => extensionScheduler.dispose());
    const artifactMountWatch = startAppArtifactMountWatch(deps, projectService);
    stops.push(() => artifactMountWatch.dispose());
    const notificationWakeTimer = startNotificationWakeTimer(domain.notificationService);
    stops.push(() => clearInterval(notificationWakeTimer));
    registerAppRuntime(app, deps, input, {
      admission: host.admission,
      extensionScheduler,
      host: runtimeHost,
      sessionService,
      terminalSupervisor,
    });
    sessions.connectQueueDrain();
    sessions.connectIdleTurn((id) => deliverIdleFollowUp(deps, id));
    const { close, startupSettled } = await startAppLifecycle({
      deps,
      closeSessionHooks: sessions.closeHooks,
      notificationWakeTimer,

      unsubscribeExtensionEvents,
      extensionRuntime,
      extensionStartup,
      extensionScheduler,
      artifactMountWatch,
      automationService,
      terminalSupervisor,
      closeDb: host.close,
      closeAccount: host.closeAccount,
    });
    // Once startup owns the graph its ordered closer drains all workers before releasing SQLite.
    stops.splice(0, stops.length, close);
    const connected = await account.connectAccountRelay({ app, close, deps, eventBus });
    return { ...connected, extensionsReady: extensionStartup, startupSettled };
  } catch (error) {
    return failed(error);
  }
};
