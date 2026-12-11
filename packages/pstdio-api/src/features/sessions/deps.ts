import type { RouteDeps } from "../deps";

export type SessionsRouteDeps = Pick<
  RouteDeps,
  | "accountService"
  | "activityEventsService"
  | "personalHistoryService"
  | "harnessRegistry"
  | "eventBus"
  | "extensionStorageService"
  | "preferencesDBService"
  | "fileService"
  | "projectService"
  | "workspaceService"
  | "sessionQueueEntriesService"
  | "sessionQueueLifecycle"
  | "sessionService"
  | "settingsService"
  | "workspaceService"
  | "workspaceCapacityService"
  | "workspaceSessionService"
> &
  Pick<Partial<RouteDeps>, "sessionInstructionFiles">;
