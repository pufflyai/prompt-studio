import type { createWorkspaceSessionsDBService } from "pstdio-db";
import type { createSqliteWorkspaceSessionsAppService } from "pstdio-db/sqlite";
import type { EventBus } from "../features/sync/event-bus";
import type { createWorkspaceMaintenance } from "./workspace-maintenance";

export type WorkspaceSessionServiceDeps = {
  workspaceSessionsDBService:
    | ReturnType<typeof createWorkspaceSessionsDBService>
    | ReturnType<typeof createSqliteWorkspaceSessionsAppService>;
  eventBus: EventBus;
  maintenance: ReturnType<typeof createWorkspaceMaintenance>;
};

export const createWorkspaceSessionService = (deps: WorkspaceSessionServiceDeps) => {
  const raw = deps.workspaceSessionsDBService;

  const link = async (workspaceId: string, sessionId: string) => {
    const record = await raw.link(workspaceId, sessionId);
    deps.eventBus.emit("workspace_sessions", "set", record);
    return record;
  };

  return {
    link,
    getWorkspaceBySessionId: async (sessionId: string, options?: { forLaunch: true }) => {
      const workspace = await raw.getWorkspaceBySessionId(sessionId);
      return options?.forLaunch && workspace && (await deps.maintenance.isRunning(workspace.id))
        ? { ...workspace, initializing: true }
        : workspace;
    },
    listByWorkspace: raw.listByWorkspace,
    listLinks: raw.listLinks,
    listSessionLinks: raw.listSessionLinks,
    activeWorkspaceIds: raw.activeWorkspaceIds,
  };
};
