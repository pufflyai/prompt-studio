import type { HistorySessionReads } from "../../services/personal-history/session-reads";
import type { RouteDeps } from "../deps";

export type SessionsRouteDeps = Pick<
  RouteDeps,
  | "accountService"
  | "activityEventsService"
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
  | "workspaceCapacityService"
  | "workspaceSessionService"
> & {
  personalHistoryService: Omit<RouteDeps["personalHistoryService"], "getSession" | "queuedMessages"> &
    HistorySessionReads;
};
