import {
  type CorePreferenceAdmission,
  closeSqliteAppOperations,
  createExtensionInstancesDBService,
  createInstalledExtensionSourcesDBService,
  createNotificationsDBService,
  createSessionQueueEntriesDBService,
  createSqliteAutomationTokensAppService,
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
} from "pstdio-db/sqlite";

/** Local execution metadata and adapters to the actual Records owners. */
export const createSqliteAppLocalServices = (input: {
  db: SqliteDbClient;
  core: { links: LocalResourceLinks; preferences: CorePreferenceAdmission };
  cleanup: LocalResourceCleanupHandlers;
}) => {
  const { db, core, cleanup } = input;
  const sessionsDBService = createSqliteSessionsAppService(db, core.links, cleanup);
  const workspacesDBService = createSqliteWorkspacesAppService(db, core.links, cleanup);
  const extensionConnectionsDBService = createSqliteExtensionConnectionsAppService(db, core.preferences);
  return {
    environmentDBService: createSqliteEnvironmentAppService(db),
    projectsDBService: createSqliteProjectsAppService(db),
    automationDBService: createSqliteAutomationTokensAppService(db),
    sessionQueueEntriesDBService: createSessionQueueEntriesDBService(db),
    sessionsDBService,
    settingsDBService: createSqliteSettingsAppService(db),
    workspacesDBService,
    workspaceSessionsDBService: createSqliteWorkspaceSessionsAppService(db, core.links),
    filesDBService: createSqliteFilesAppService(db, core.links),
    notificationsDBService: createNotificationsDBService(db),
    installedExtensionSourcesDBService: createInstalledExtensionSourcesDBService(db),
    extensionInstancesDBService: createExtensionInstancesDBService(db),
    extensionConnectionsDBService,
    extensionFilesDBService: createSqliteExtensionFilesAppService(db),
    extensionSkillPreferencesDBService: createSqliteExtensionSkillPreferencesAppService(db, core.preferences),
    extensionAutomationPreferencesDBService: createSqliteExtensionAutomationPreferencesAppService(db, core.preferences),
    extensionSettingsDBService: createSqliteExtensionSettingsAppService(db, core.preferences),
    preferencesDBService: createSqlitePreferencesAppService(db, core.preferences),
    webviewPreferencesDBService: createSqliteWebviewPreferencesAppService(db, core.preferences),
    extensionOwners: createSqliteExtensionOwners(db),
    syncState: createSqliteSyncState(db, core.links),
    close: () => closeSqliteAppOperations(db),
    async recover() {
      await extensionConnectionsDBService.recover();
      // The one bounded journal includes both session and workspace cleanup receipts.
      await sessionsDBService.recoverResourceRemovals();
    },
  };
};
