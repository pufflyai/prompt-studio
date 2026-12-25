import { statfs } from "node:fs/promises";
import {
  createActivityEventsDBService,
  createAssetTransfersDBService,
  createAutomationDBService,
  createBoardViewsDBService,
  createEnvironmentDBService,
  createExtensionAutomationPreferencesDBService,
  createExtensionConnectionsDBService,
  createExtensionFilesDBService,
  createExtensionInstancesDBService,
  createExtensionResourceSequencesDBService,
  createExtensionSettingsDBService,
  createExtensionSkillPreferencesDBService,
  createExtensionStorageDBService,
  createExtensionUserDataDBService,
  createFilesDBService,
  createInstalledExtensionSourcesDBService,
  createNotificationsDBService,
  createPreferencesDBService,
  createProjectInfoDBService,
  createProjectsDBService,
  createResourceLinksDBService,
  createSessionQueueEntriesDBService,
  createSessionsDBService,
  createSettingsDBService,
  createSkillsDBService,
  createWebviewPreferencesDBService,
  createWorkspaceSessionsDBService,
  createWorkspacesDBService,
  type DbClient,
} from "pst-db";
import type { EventBus } from "./features/sync/event-bus";
import { createLegacySyncState } from "./features/sync/legacy-sync-state";
import { publishBoardOwnerRename } from "./features/views/board-owner-renames";
import { legacyCloudOwners } from "./services/legacy-cloud-owners";
import type { createProjectWork } from "./services/project-work";
import { upgradeArtifactFileProjections } from "./services/shared-files/artifact-projection-upgrade";
import { storageObserver } from "./services/shared-files/storage-observation";

// Recovery points use the free space of the disk that holds the database, with no fixed quota.
const freeBytes = (path: string) => async () => {
  const disk = await statfs(path);
  return disk.bavail * disk.bsize;
};

export const createAppDatabaseServices = (
  db: DbClient,
  databasePath: string,
  work?: ReturnType<typeof createProjectWork>,
  eventBus?: EventBus,
) => ({
  syncState: createLegacySyncState(db),
  assetTransfersDBService: createAssetTransfersDBService(db),
  environmentDBService: createEnvironmentDBService(db),
  boardViewsDBService: createBoardViewsDBService(db),
  projectsDBService: createProjectsDBService(db),
  automationDBService: createAutomationDBService(db),
  sessionQueueEntriesDBService: createSessionQueueEntriesDBService(db),
  sessionsDBService: createSessionsDBService(db),
  settingsDBService: createSettingsDBService(db),
  workspacesDBService: createWorkspacesDBService(db),
  workspaceSessionsDBService: createWorkspaceSessionsDBService(db),
  skillsDBService: createSkillsDBService(db),
  filesDBService: createFilesDBService(db),
  activityEventsDBService: createActivityEventsDBService(db),
  notificationsDBService: createNotificationsDBService(db),
  installedExtensionSourcesDBService: createInstalledExtensionSourcesDBService(
    db,
    eventBus ? (change) => publishBoardOwnerRename(db, eventBus, change) : undefined,
  ),
  extensionInstancesDBService: createExtensionInstancesDBService(db),
  extensionConnectionsDBService: createExtensionConnectionsDBService(db),
  extensionFilesDBService: createExtensionFilesDBService(db),
  extensionSkillPreferencesDBService: createExtensionSkillPreferencesDBService(db),
  extensionAutomationPreferencesDBService: createExtensionAutomationPreferencesDBService(db),
  extensionUserDataService: createExtensionUserDataDBService(db),
  extensionStorageDBService: createExtensionStorageDBService(db, storageObserver, {
    freeBytes: freeBytes(databasePath),
    legacyRecoveryOwners: legacyCloudOwners,
    withProjectWork: work?.run,
  }),
  resourceLinksDBService: createResourceLinksDBService(db),
  extensionResourceSequencesDBService: createExtensionResourceSequencesDBService(db),
  projectInfoDBService: createProjectInfoDBService(db),
  extensionSettingsDBService: createExtensionSettingsDBService(db),
  preferencesDBService: createPreferencesDBService(db),
  webviewPreferencesDBService: createWebviewPreferencesDBService(db),
});

export const upgradeAppStorage = async (
  storage: ReturnType<typeof createAppDatabaseServices>["extensionStorageDBService"],
) => {
  await upgradeArtifactFileProjections({
    projections: storage.fileProjections,
    contexts: await storage.fileProjections.legacyContexts(),
  });
};

export { openLegacyAppDatabase as openAppDatabase } from "./open-legacy-app-database";
