import type { ExtensionTerminalApi } from "pstdio-api-contracts/extension-kernel";
import type { RouteDeps } from "../deps";
import type { ExtensionWebviewUrlIssuer } from "./extension-webview-access";

export type ExtensionsRouteDeps = Pick<
  RouteDeps,
  | "invocationAuthority"
  | "runtime"
  | "environmentService"
  | "accountService"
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
  | "workspaceCapacityService"
  | "workspaceSessionService"
> & {
  automationService: RouteDeps["automationService"];
  sessionInstructionFiles?: RouteDeps["sessionInstructionFiles"];
  activityEventsService: RouteDeps["activityEventsService"];
  extensionAutomationPreferencesService: RouteDeps["extensionAutomationPreferencesService"];
  extensionFileService: RouteDeps["extensionFileService"];
  extensionStorageService: RouteDeps["extensionStorageService"];
  fileService: RouteDeps["fileService"];
  projectService: RouteDeps["projectService"];
  sessionService: RouteDeps["sessionService"];
  workspaceService: RouteDeps["workspaceService"];
  webviewCacheRoot?: string;
  extensionUpgradeService?: RouteDeps["extensionUpgradeService"];
  /** Host PTY supervisor api; owned by the app runtime, disposed on app close. */
  terminal?: ExtensionTerminalApi;
};

export type ExtensionWebviewRouteDeps = Pick<RouteDeps, "extensionWebviewAccess" | "ensureExtensionWebviews">;

export interface ExtensionWebviewMetadataDeps {
  extensionWebviewAccess: ExtensionWebviewUrlIssuer;
}

export type ScheduleAdmissionDeps = ExtensionsRouteDeps & Pick<RouteDeps, "environmentService">;
