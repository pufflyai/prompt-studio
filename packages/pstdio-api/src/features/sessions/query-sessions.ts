import type { ExtensionSessionQuery } from "pstdio-api-contracts/extension-kernel";
import { createReadBoundary } from "pstdio-extensions";
import { queryReadableSessions } from "../../services/personal-history/queries";
import type { HistoryWorkspaceReads } from "../../services/personal-history/workspace-reads";
import type { SessionsRouteDeps } from "./deps";
import { toExtensionSession } from "./extension-session";

export class SessionQueryWorkspaceNotFound extends Error {
  constructor(id: string) {
    super(`Workspace not found: ${id}`);
  }
}

export const resolveSessionQueryWorkspaceId = async (
  deps: {
    workspaceService: {
      get(id: string): Promise<{ id: string; project_id: string } | null>;
      getByShorthand(projectId: string, shorthand: string): Promise<{ id: string; project_id: string } | null>;
    };
    personalHistoryService: HistoryWorkspaceReads;
  },
  projectId: string,
  value?: string,
  signal?: AbortSignal,
) => {
  const read = createReadBoundary(signal);
  if (value) {
    let workspace = await read(() => deps.workspaceService.get(value!));
    if (workspace?.project_id !== projectId)
      workspace = await read(() => deps.workspaceService.getByShorthand(projectId, value!));
    if (!workspace)
      workspace = await read(() => deps.personalHistoryService.getWorkspace(value, projectId, { signal }));
    if (!workspace)
      workspace = await read(() => deps.personalHistoryService.getWorkspaceByShorthand(projectId, value, { signal }));
    if (!workspace || workspace.project_id !== projectId) throw new SessionQueryWorkspaceNotFound(value);
    return workspace.id;
  }
};

export const queryExtensionSessions = async (
  deps: Pick<SessionsRouteDeps, "sessionService" | "workspaceService" | "personalHistoryService">,
  projectId: string,
  input: ExtensionSessionQuery = {},
  signal?: AbortSignal,
) => {
  if (input.ids && (input.ids.length > 50 || !input.ids.every((id) => typeof id === "string")))
    throw new Error("Select at most 50 session IDs.");
  const read = createReadBoundary(signal);
  const workspaceId = await resolveSessionQueryWorkspaceId(deps, projectId, input.workspaceId, signal);
  const page = await read(() => queryReadableSessions(deps, projectId, { ...input, workspaceId }));
  return { items: page.rows.map((row) => toExtensionSession(row, row.workspace_id)), nextCursor: page.nextCursor };
};
