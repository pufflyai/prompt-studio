import type { RouteDeps } from "../deps";
import type { ScheduleCursorStore } from "./extension-schedule-admission/latest-schedule-journal";
import type { ExtensionWebviewUrlIssuer } from "./extension-webview-access";

// Workspace operations and session hooks dispatch extension events with the same services.
export type ExtensionRuntimeDeps = Pick<
  RouteDeps,
  | "extensionApiMode"
  | "recordsService"
  | "recordProjections"
  | "resourceNumberRecords"
  | "resourceSeenRecords"
  | "resourceActivityStore"
  | "publishedExtensionCatalog"
  | "invocationAuthority"
  | "environmentService"
  | "artifactMountWrites"
  | "personalHistoryService"
  | "accountService"
  | "assetTransferService"
  | "harnessRegistry"
  | "eventBus"
  | "boardViewsService"
  | "resourceLinksService"
  | "extensionService"
  | "extensionInstallations"
  | "extensionRuntimeCatalog"
  | "extensionResourceSequencesService"
  | "projectInfoService"
  | "extensionConnectionService"
  | "extensionProcessEnvironment"
  | "extensionProcessOwners"
  | "extensionSettingsDBService"
  | "preferencesDBService"
  | "extensionSettingsService"
  | "notificationService"
  | "sessionQueueEntriesService"
  | "sessionQueueLifecycle"
  | "settingsService"
  | "storagePositions"
  | "skillService"
  | "localDevice"
  | "workspaceCapacityService"
  | "workspaceSessionService"
  | "automationService"
  | "activityEventsService"
  | "extensionAutomationPreferencesService"
  | "extensionFileService"
  | "extensionStorageService"
  | "fileService"
  | "projectService"
  | "sessionService"
  | "workspaceService"
>;

export type ExtensionsRouteDeps = ExtensionRuntimeDeps &
  Pick<RouteDeps, "runtime" | "terminal"> & {
    scheduleCursors?: ScheduleCursorStore;
    webviewCacheRoot?: string;
    extensionUpgradeService?: RouteDeps["extensionUpgradeService"];
  };

export type ExtensionWebviewRouteDeps = Pick<RouteDeps, "extensionWebviewAccess" | "ensureExtensionWebviews">;

export interface ExtensionWebviewMetadataDeps {
  extensionWebviewAccess: ExtensionWebviewUrlIssuer;
}

export type ScheduleAdmissionDeps = ExtensionsRouteDeps;
