import type { RouteDeps } from "../deps";

export type SessionsRouteDeps = Pick<
  RouteDeps,
  | "invocationAuthority"
  | "accountService"
  | "activityEventsService"
  | "personalHistoryService"
  | "harnessRegistry"
  | "eventBus"
  | "preferencesDBService"
  | "fileService"
  | "projectService"
  | "workspaceService"
  | "sessionQueueEntriesService"
  | "sessionQueueLifecycle"
  | "sessionService"
  | "settingsService"
  | "workspaceService"
  | "localDevice"
  | "workspaceCapacityService"
  | "workspaceSessionService"
>;
