import {
  type CorePreferenceAdmission,
  closeSqliteAppOperations,
  createExtensionInstancesDBService,
  createInstalledExtensionSourcesDBService,
  createNotificationsDBService,
  createSessionQueueEntriesDBService,
  createSqliteAutomationTokensAppService,
  type createSqliteCoreServices,
  createSqliteEnvironmentAppService,
  createSqliteExtensionAutomationPreferencesAppService,
  createSqliteExtensionConnectionsAppService,
  createSqliteExtensionFilesAppService,
  createSqliteExtensionOwners,
  createSqliteExtensionSettingsAppService,
  createSqliteExtensionSkillPreferencesAppService,
  createSqliteFilesAppService,
  createSqlitePreferencesAppService,
  createSqliteProjectsAppService,
  createSqliteSessionsAppService,
  createSqliteSettingsAppService,
  createSqliteSyncState,
  createSqliteWebviewPreferencesAppService,
  createSqliteWorkspaceSessionsAppService,
  createSqliteWorkspacesAppService,
  type LocalResourceCleanupHandlers,
  type LocalResourceLinks,
  type SqliteDbClient,
  type SubmissionCheck,
} from "pst-db/sqlite";
import { createSqliteHistoryNotifications } from "./sqlite-app-history-notifications";

/** Local execution metadata and adapters to the actual Records owners. */
export const createSqliteAppLocalServices = (input: {
  db: SqliteDbClient;
  history: Pick<ReturnType<typeof createSqliteCoreServices>["history"], "revision">;
  core: { links: LocalResourceLinks; preferences: CorePreferenceAdmission; checkSubmission: SubmissionCheck };
  cleanup: LocalResourceCleanupHandlers;
  log?: Parameters<typeof createSqliteSessionsAppService>[4];
  projectFiles?: Parameters<typeof createSqliteProjectsAppService>[1];
}) => {
  const { db, core, cleanup } = input;
  const projectsDBService = createSqliteProjectsAppService(db, input.projectFiles);
  const historyChanges = createSqliteHistoryNotifications(input.history);
  const sessionsDBService = historyChanges.observe(
    createSqliteSessionsAppService(db, core.links, cleanup, core.checkSubmission, input.log),
  );
  const workspacesDBService = historyChanges.observe(createSqliteWorkspacesAppService(db, core.links, cleanup));
  const extensionConnectionsDBService = createSqliteExtensionConnectionsAppService(db, core.preferences);
  return {
    environmentDBService: createSqliteEnvironmentAppService(db),
    projectsDBService,
    automationDBService: createSqliteAutomationTokensAppService(db),
    sessionQueueEntriesDBService: historyChanges.observe(createSessionQueueEntriesDBService(db, core.checkSubmission)),
    sessionsDBService,
    settingsDBService: createSqliteSettingsAppService(db),
    workspacesDBService,
    workspaceSessionsDBService: historyChanges.observe(createSqliteWorkspaceSessionsAppService(db, core.links)),
    filesDBService: historyChanges.observe(createSqliteFilesAppService(db, core.links)),
    notificationsDBService: createNotificationsDBService(db),
    installedExtensionSourcesDBService: createInstalledExtensionSourcesDBService(db),
    extensionInstancesDBService: createExtensionInstancesDBService(db),
    extensionConnectionsDBService,
    extensionFilesDBService: historyChanges.observe(createSqliteExtensionFilesAppService(db)),
    extensionSkillPreferencesDBService: createSqliteExtensionSkillPreferencesAppService(db, core.preferences),
    extensionAutomationPreferencesDBService: createSqliteExtensionAutomationPreferencesAppService(db, core.preferences),
    extensionSettingsDBService: createSqliteExtensionSettingsAppService(db, core.preferences),
    preferencesDBService: createSqlitePreferencesAppService(db, core.preferences),
    webviewPreferencesDBService: createSqliteWebviewPreferencesAppService(db, core.preferences),
    extensionOwners: createSqliteExtensionOwners(db),
    syncState: createSqliteSyncState(db, core.links),
    observeHistoryChanges: historyChanges.subscribe,
    async close() {
      try {
        await closeSqliteAppOperations(db);
      } finally {
        historyChanges.close();
      }
    },
    async recover() {
      await projectsDBService.recoverProjectFiles();
      await extensionConnectionsDBService.recover();
      // The one bounded journal includes both session and workspace cleanup receipts.
      await sessionsDBService.recoverResourceRemovals();
    },
  };
};
