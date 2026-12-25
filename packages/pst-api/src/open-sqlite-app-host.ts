import { basename, dirname, join } from "node:path";
import { resourceEvents } from "pst-api-contracts/extension-kernel";
import type { CreateAppInput } from "./app-contracts";
import { createAppFileWritePolicy, createAppSettingsService, createAppWorkspaceHooks } from "./app-domain-services";
import { createAppHistoryLifetime } from "./app-history-lifetime";
import { createAppHistoryPublication } from "./app-history-publication";
import { createAppSessionQueue, createAppSessions } from "./app-sessions";
import { createAutomationService } from "./features/automation/automation-service";
import type { RouteDeps } from "./features/deps";
import { fireExtensionEventAsync } from "./features/extensions/extension-event-runtime";
import { RuntimeAdmission } from "./features/runtime/runtime-admission";
import type { EventBus } from "./features/sync/event-bus";
import { apiLogger } from "./lib/logger";
import { openSqliteAppDomain } from "./open-sqlite-app-domain";
import { createAppAccount } from "./services/account/app-account";
import { nativeAccountFile } from "./services/account/native-account";
import { withPrivateWorkspaceRoot } from "./services/account/private-project-location";
import { createRecordsHistory } from "./services/core-records/history/records-history";
import { createPersonalIdentity } from "./services/personal-history/identity";
import { createProjectWork } from "./services/project-work";
import { createNativeFieldSessions } from "./services/records-native/field-sessions";
import { publishResourceAnchorChanges } from "./services/resource-anchor-events";
import { createWorkspaceCapacityService } from "./services/workspace-capacity-service";
import { createSqliteAppLifetime } from "./sqlite-app-lifetime";

type HostInput = Pick<CreateAppInput, "config" | "lifecycle"> & {
  experimental?: boolean;
  eventBus: EventBus;
  getCommandDeps: () => RouteDeps;
  personalState?: Parameters<typeof openSqliteAppDomain>[0]["personalState"];
};

export const openSqliteAppHost = async (input: HostInput) => {
  const { config, eventBus, getCommandDeps } = input;
  const storageRoot = config.storage.root;
  if (basename(config.database.path) !== "pstdio.db")
    throw new Error("SQLite requires a dedicated home with the standard database path");
  const accountFile = nativeAccountFile(config.database.path, storageRoot, config.accountFile);
  const projectWork = createProjectWork();
  let identity: ReturnType<typeof createPersonalIdentity> | undefined;
  let personalState = input.personalState;
  const opened = await openSqliteAppDomain({
    home: dirname(config.database.path),
    experimental: input.experimental,
    lifecycle: input.lifecycle,
    storageRoot,
    eventBus,
    projectWork,
    identity: () => identity,
    workspaceHooks: createAppWorkspaceHooks(getCommandDeps, (root, bind) =>
      withPrivateWorkspaceRoot(accountFile, root, bind),
    ),
    beforeFileWrite: createAppFileWritePolicy(getCommandDeps),
    personalState: () => {
      if (!personalState) throw new Error("Personal history is still opening");
      return personalState();
    },
    cleanup: {
      onCleanupError: (err, resource) =>
        apiLogger.warn(
          { err, resource, event: "resource_anchors.cleanup_failed" },
          "Local resource cleanup will retry",
        ),
      onRepaired: (changes) => publishResourceAnchorChanges(eventBus, changes, "remove"),
    },
  });
  const { deviceId, state, domain } = opened;
  const { stops, close, failed } = createSqliteAppLifetime("host", opened.close);
  try {
    stops.push(
      state.manager.subscribeRenumbered((projectId, event) =>
        fireExtensionEventAsync(getCommandDeps(), projectId, resourceEvents.renumbered, event),
      ),
    );
    const account = createAppAccount(config, domain.environmentService, domain.projectService, domain.workspaceService);
    const owners = createAppHistoryLifetime(account.accountService);
    const accountLifetime = createSqliteAppLifetime("account", owners.close);
    stops.push(accountLifetime.close);
    await account.accountService.restoreLocalRemovalBarrier(deviceId, (id) => {
      projectWork.suspend(id);
      projectWork.hide(id);
    });
    identity = owners.ownIdentity(
      createPersonalIdentity({ account: account.accountService, eventBus, changed: () => {} }),
    );
    const admission = new RuntimeAdmission();
    const sessions = createAppSessions({
      admission,
      sessionsDBService: state.app.sessionsDBService,
      eventBus,
      deps: getCommandDeps,
    });
    const hooks = createSqliteAppLifetime("session hooks", sessions.closeHooks);
    stops.push(hooks.close);
    const publication = owners.ownHistory(
      createAppHistoryPublication({
        state,
        approvals: {
          current: (id) => sessions.sessionService.store.get(id)?.approvalService.pendingRequests() ?? [],
          watch: (changed) =>
            sessions.sessionService.store.watch((id, patch) => {
              if (patch?.path === "/approval_requests") changed(id);
            }),
        },
        identity,
        projectWork,
        deviceId,
        onError: (err) =>
          apiLogger.warn({ err, event: "history.publication_failed" }, "Could not publish local history"),
      }),
    );
    await publication.start();
    const history = createRecordsHistory({
      manager: state.manager,
      identity,
      projectWork,
      eventBus,
      storageRoot,
      onError: (err) => apiLogger.warn({ err, event: "history.refresh_failed" }, "Could not refresh remote history"),
    });
    accountLifetime.stops.push(history.close);
    personalState ??= history.fullState;
    const nativeFields = createNativeFieldSessions({
      manager: state.manager,
      storageRoot,
      onFallback: (reason) =>
        apiLogger.warn({ event: "native.issuer.file_fallback", reason }, "Native editor secrets use local files."),
    });
    stops.push(nativeFields.close);
    const sessionQueueEntriesService = createAppSessionQueue(state.app, eventBus, sessions.deliverIdleTurn);
    const settingsService = await createAppSettingsService({
      settingsDb: state.app.settingsDBService,
      eventBus,
      onCapacityAvailable: sessions.drainSessionQueue,
    });
    const workspaceCapacityService = createWorkspaceCapacityService({
      path: join(storageRoot, "device-workspace-capacity.json"),
      deviceId,
      activeWorkspaceIds: domain.workspaceSessionService.activeWorkspaceIds,
      onCapacityAvailable: sessions.drainSessionQueue,
    });
    const automationService = createAutomationService({
      experimental: true,
      automationDBService: state.app.automationDBService,
      getCommandDeps,
      maxRunsPerMinute: config.automation.runsPerMinute,
      projectWork,
    });
    const automation = createSqliteAppLifetime("automation", automationService.close);
    stops.push(automation.close);
    return {
      state,
      deviceId,
      identity,
      publication,
      nativeFields,
      history,
      account,
      closeAccount: accountLifetime.close,
      admission,
      sessions: { ...sessions, closeHooks: hooks.close },
      close,
      domain: {
        ...domain,
        personalHistoryService: history,
        accountService: account.accountService,
        sessionService: sessions.sessionService,
        sessionQueueLifecycle: sessions.sessionQueueLifecycle,
        sessionQueueEntriesService,
        settingsService,
        workspaceCapacityService,
        automationService: { ...automationService, close: automation.close },
      },
    };
  } catch (error) {
    return failed(error);
  }
};
