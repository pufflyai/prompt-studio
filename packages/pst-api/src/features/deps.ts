import type { ExtensionApiMode, ExtensionStoragePositionsApi } from "pst-api-contracts/extension-host";
import type { ExtensionTerminalApi } from "pst-api-contracts/extension-kernel";
import type {
  createActivityEventsDBService,
  createBoardViewsDBService,
  createEnvironmentDBService,
  createExtensionResourceSequencesDBService,
  createExtensionSettingsDBService,
  createExtensionStorageDBService,
  createInstalledExtensionSourcesDBService,
  createPreferencesDBService,
  createSessionQueueEntriesDBService,
  createSessionsDBService,
  createWebviewPreferencesDBService,
} from "pst-db";
import type {
  createSqlitePreferencesAppService,
  createSessionQueueEntriesDBService as createSqliteQueue,
  createSqliteSessionEvents,
} from "pst-db/sqlite";
import type { createNativeAccount } from "../services/account/native-account";
import type { createAssetTransferService } from "../services/asset-transfer-service";
import type { createCoreResourceActivity } from "../services/core-records/activity";
import type { createCoreProjectInfo } from "../services/core-records/project-info";
import type { createCorePublishedExtensions } from "../services/core-records/published-extension";
import type { PublishedExtensionInput } from "../services/core-records/published-extension-types";
import type { createResourceEdges } from "../services/core-records/resource-edges";
import type { createCoreResourceNumbers } from "../services/core-records/resource-numbers/service";
import type { createCoreSeen } from "../services/core-records/seen";
import type { createExtensionAutomationPreferencesService } from "../services/extension-automation-preferences-service";
import type { createExtensionFileService } from "../services/extension-file-service";
import type { ExtensionInstallations } from "../services/extension-installations";
import type { createExtensionService } from "../services/extension-service";
import type { createExtensionUpgradeService } from "../services/extension-upgrade-service";
import type { createFileService } from "../services/file-service";
import type { createNativeDocumentService } from "../services/native-documents/documents";
import type { createNotificationService } from "../services/notification-service";
import type { createPersonalHistoryService } from "../services/personal-history/service";
import type { createProjectService } from "../services/project-service";
import type { createProjectRecovery } from "../services/records/recovery";
import type { RecordsService } from "../services/records/types";
import type { createSessionQueueService } from "../services/session-queue-service";
import type { createSessionService } from "../services/session-service";
import type { createSettingsService } from "../services/settings-service";
import type { SkillService } from "../services/skill-read-service";
import type { createSqliteExtensionFileService } from "../services/sqlite-extension-files";
import type { createSyncService } from "../services/sync-service";
import type { createTextEditingService } from "../services/text-editing/service";
import type { createWorkspaceCapacityService } from "../services/workspace-capacity-service";
import type { createWorkspaceService } from "../services/workspace-service";
import type { createWorkspaceSessionService } from "../services/workspace-session-service";
import type { createAutomationService } from "./automation/automation-service";
import type { ArtifactMountWriteLedger } from "./extensions/artifact-mount-watch/write-ledger";
import type { createExtensionConnectionService } from "./extensions/extension-connection-service";
import type { ExtensionProcessOwners } from "./extensions/extension-process-owners";
import type { createExtensionSettingsService } from "./extensions/extension-settings-service";
import type { ExtensionWebviewAccess } from "./extensions/extension-webview-access";
import type { ProcessEnvironmentPermissions } from "./extensions/process-environment/permissions";
import type { ProjectExtensionRuntimeCatalog } from "./extensions/project-extension-runtime-catalog";
import type { HarnessRegistryService } from "./harnesses/harness-registry-service";
import type { RuntimeRouteDeps } from "./runtime/routes";
import type { createSessionImportService } from "./sessions/imports/service";
import type { createSessionQueueLifecycle } from "./sessions/session-queue-lifecycle";
import type { EventBus } from "./sync/event-bus";
import type { createWorkspaceMergeReceipts } from "./workspaces/workspace-merge-receipts";

export interface ReadinessChecks {
  database: boolean;
  storage: boolean;
}

// Master container for the API's services. Per-feature subsets live in
// `features/<name>/deps.ts` as Pick<RouteDeps, ...> aliases. Route factories
// and handlers should accept the narrow per-feature deps so adding a service
// here does not silently widen every feature's surface.
export interface RouteDeps {
  extensionApiMode: ExtensionApiMode;
  recordsService?: RecordsService;
  recordProjections?: ReturnType<typeof import("../services/record-storage/projections").createRecordProjectionStore>;
  recordsRecovery?: ReturnType<typeof createProjectRecovery>;
  resourceNumberRecords?: ReturnType<typeof createCoreResourceNumbers>;
  resourceSeenRecords?: ReturnType<typeof createCoreSeen>;
  resourceActivityStore?: (projectId: string) => ReturnType<typeof createCoreResourceActivity>;
  publishedExtensionCatalog?: (
    projectId: string,
    access: Pick<PublishedExtensionInput, "authorizeWrite" | "readPolicy" | "signal">,
  ) => ReturnType<typeof createCorePublishedExtensions>;
  invocationAuthority: ReturnType<typeof import("./invocation-authority/authority").createInvocationAuthority>;
  accountService: ReturnType<typeof createNativeAccount>;
  personalHistoryService: ReturnType<typeof createPersonalHistoryService> & {
    attachRecords?(feed: {
      projectId: string;
      owner: { managerOrigin: string; accountId: string };
      signal: AbortSignal;
    }): { close(): Promise<void> };
    watchCheckpoints?(
      projectId: string,
      changed: () => void,
      retire: () => void,
      id: string,
      deviceId: string,
    ): () => void;
  };
  assetTransferService: Omit<ReturnType<typeof createAssetTransferService>, "collect"> &
    Partial<Pick<ReturnType<typeof createAssetTransferService>, "collect">>;
  environmentService: ReturnType<typeof createEnvironmentDBService>;
  storagePositions: ExtensionStoragePositionsApi;
  boardViewsService?: ReturnType<typeof createBoardViewsDBService>;
  extensionWebviewAccess: ExtensionWebviewAccess;
  readiness: ReadinessChecks;
  eventBus: EventBus;
  automationService: ReturnType<typeof createAutomationService>;
  harnessRegistry: HarnessRegistryService;
  projectService: ReturnType<typeof createProjectService>;
  sessionService: ReturnType<typeof createSessionService<ReturnType<typeof createSessionsDBService>>>;

  sessionImports: ReturnType<typeof createSessionImportService>;
  sessionQueueEntriesService: ReturnType<
    typeof createSessionQueueService<ReturnType<typeof createSessionQueueEntriesDBService | typeof createSqliteQueue>>
  >;
  sessionQueueLifecycle: ReturnType<typeof createSessionQueueLifecycle>;
  settingsService: ReturnType<typeof createSettingsService>;
  localDevice: { deviceId: string; deviceName: string };
  workspaceCapacityService: ReturnType<typeof createWorkspaceCapacityService>;
  workspaceService: ReturnType<typeof createWorkspaceService>;
  workspaceMergeReceipts: ReturnType<typeof createWorkspaceMergeReceipts>;
  workspaceSessionService: ReturnType<typeof createWorkspaceSessionService>;
  skillService: SkillService;
  fileService: ReturnType<typeof createFileService>;
  notificationService: ReturnType<typeof createNotificationService>;
  nativeDocuments: ReturnType<typeof createNativeDocumentService>;
  textEditing: ReturnType<typeof createTextEditingService>;
  installedExtensionSourcesService: ReturnType<typeof createInstalledExtensionSourcesDBService>;
  extensionAutomationPreferencesService: ReturnType<typeof createExtensionAutomationPreferencesService>;
  resourceLinksService: ReturnType<typeof createResourceEdges>;
  extensionResourceSequencesService?: ReturnType<typeof createExtensionResourceSequencesDBService>;
  projectInfoService: Pick<ReturnType<typeof createCoreProjectInfo>, "read" | "write">;
  extensionFileService: ReturnType<typeof createExtensionFileService | typeof createSqliteExtensionFileService>;
  extensionConnectionService: ReturnType<typeof createExtensionConnectionService>;
  extensionProcessEnvironment: ProcessEnvironmentPermissions;
  /** Owns children started with extension lifetime; stops them when their source generation ends. */
  extensionProcessOwners: ExtensionProcessOwners;
  extensionSettingsDBService: ReturnType<typeof createExtensionSettingsDBService>;
  preferencesDBService: ReturnType<typeof createPreferencesDBService | typeof createSqlitePreferencesAppService>;
  webviewPreferencesDBService: ReturnType<typeof createWebviewPreferencesDBService>;
  extensionService: ReturnType<typeof createExtensionService>;
  extensionUpgradeService: ReturnType<typeof createExtensionUpgradeService>;
  extensionInstallations: ExtensionInstallations;
  ensureExtensionWebviews: (installedExtensionId: string, webviewId?: string) => Promise<void>;
  extensionRuntimeCatalog: ProjectExtensionRuntimeCatalog;
  extensionSettingsService: ReturnType<typeof createExtensionSettingsService>;
  extensionStorageService?: ReturnType<typeof createExtensionStorageDBService>;
  /** Writes made through the artifact mount API, so the mount watcher does not report them. */
  artifactMountWrites: ArtifactMountWriteLedger;
  syncService: ReturnType<typeof createSyncService>;
  activityEventsService:
    | ReturnType<typeof createActivityEventsDBService>
    | Pick<
        ReturnType<typeof createSqliteSessionEvents>,
        "appendSessionEvent" | "lastSessionExit" | "recentSessionActions"
      >;
  /** Host PTY supervisor api; owned by the app runtime, disposed on app close. */
  terminal?: ExtensionTerminalApi;
  runtime?: RuntimeRouteDeps;
}
