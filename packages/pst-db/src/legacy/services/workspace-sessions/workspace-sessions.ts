import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { DbClient } from "../../../db/connection.pglite";
import { resource_links, sessions, workspaces } from "../../../db/schemas.pg";
import { ensureStorageOwner } from "../extension-storage/storage-owner-key";
import { sessionColumns, workspaceColumns } from "../legacy-resource-links";

// The public link resource is a projection of the session's current workspace.
const workspaceSessionColumns = {
  id: sessions.id,
  session_id: sessions.id,
  workspace_id: sql<string>`${sessions.workspace_id}`.as("workspace_id"),
  created_at: sessions.created_at,
};
export const workspaceSessionLink = (session: { id: string; workspace_id: string | null; created_at: string }) =>
  session.workspace_id
    ? { id: session.id, session_id: session.id, workspace_id: session.workspace_id, created_at: session.created_at }
    : null;
export const retainSessionWorkspaceContext = async (
  db: Pick<DbClient, "insert" | "select">,
  session: { id: string; project_id: string | null; title: string },
  workspace: { id: string; project_id: string; name: string; workspace_shorthand: string },
) => {
  const ownerId = await ensureStorageOwner(db, { workbenchId: workspace.project_id, extensionId: "pstdio" });
  return db
    .insert(resource_links)
    .values({
      source_owner: ownerId,
      source_kind: "session",
      source_id: session.id,
      target_owner: ownerId,
      target_kind: "workspace",
      target_id: workspace.id,
      role: "context",
      details: {
        type: "workspace",
        id: workspace.id,
        label: workspace.name,
        shorthand: workspace.workspace_shorthand,
        sourceRef: { label: session.title },
      },
    })
    .onConflictDoNothing();
};

export const createWorkspaceSessionsDBService = (db: DbClient) => {
  const getWorkspaceBySessionId = async (sessionId: string) => {
    const [row] = await db
      .select({ workspace: workspaceColumns })
      .from(sessions)
      .innerJoin(
        workspaces,
        and(eq(sessions.workspace_id, workspaces.id), eq(sessions.project_id, workspaces.project_id)),
      )
      .where(eq(sessions.id, sessionId));
    return row?.workspace ?? null;
  };
  const listByWorkspace = async (workspaceId: string) =>
    db
      .select(sessionColumns)
      .from(sessions)
      .innerJoin(
        workspaces,
        and(eq(sessions.workspace_id, workspaces.id), eq(sessions.project_id, workspaces.project_id)),
      )
      .where(eq(sessions.workspace_id, workspaceId))
      .orderBy(sessions.created_at, sessions.id);
  const listSessionLinks = (sessionId: string) =>
    db
      .select(workspaceSessionColumns)
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), isNotNull(sessions.workspace_id)));
  return {
    getWorkspaceBySessionId,
    listByWorkspace,
    listSessionLinks,
  };
};
