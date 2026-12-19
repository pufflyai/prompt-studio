import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { sessions, workspaces } from "../db/schemas.sqlite";
import { markHistoryChange } from "../sqlite-services/history-changes";
import { sessionColumns, workspaceColumns } from "./local-columns";
import type { LocalResourceLinks } from "./local-resource-links";
import { admitLocalSource } from "./local-source-admission";
import { enrichLocalResource } from "./resource-views";
import { withSessionOperation } from "./session-operations";
import { workspaceSessionLink } from "./workspace-link";

const linkColumns = {
  id: sessions.id,
  session_id: sessions.id,
  workspace_id: sessions.workspace_id,
  created_at: sessions.created_at,
};
const readSource = (db: SqliteDbClient, workspaceId: string, sessionId: string) => {
  const session = db.select().from(sessions).where(eq(sessions.id, sessionId)).get();
  const workspace = db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).get();
  if (!session || !workspace || workspace.project_id !== session.project_id)
    throw new Error("Workspace does not belong to the session project.");
  if (session.workspace_id === workspaceId) throw new Error("Session is already linked to this workspace.");
  return { session, workspace };
};

export const createSqliteWorkspaceSessionsAppService = (db: SqliteDbClient, links: LocalResourceLinks) => ({
  link: (workspaceId: string, sessionId: string) =>
    withSessionOperation(db, sessionId, async () => {
      const { session, workspace } = readSource(db, workspaceId, sessionId);
      return admitLocalSource(links, "session", session, async () => {
        if (session.workspace_id) {
          const previous = db
            .select()
            .from(workspaces)
            .where(and(eq(workspaces.id, session.workspace_id), eq(workspaces.project_id, workspace.project_id)))
            .get();
          if (previous)
            await links.add(
              { type: "session", id: session.id, extensionId: "pstdio", projectId: workspace.project_id },
              [
                {
                  type: "workspace",
                  id: previous.id,
                  projectId: workspace.project_id,
                  extensionId: "pstdio",
                  role: "context",
                  label: previous.name,
                  shorthand: previous.workspace_shorthand,
                },
              ],
            );
        }
        return db.transaction(
          (tx) => {
            const current = readSource(db, workspaceId, sessionId).session;
            if (current.workspace_id !== session.workspace_id)
              throw new Error("Session workspace changed during the move; retry.");
            tx.update(sessions).set({ workspace_id: workspaceId }).where(eq(sessions.id, sessionId)).run();
            markHistoryChange(tx, "session", sessionId);
            return workspaceSessionLink({ ...session, workspace_id: workspaceId })!;
          },
          { behavior: "immediate" },
        );
      });
    }),
  getWorkspaceBySessionId: async (id: string) => {
    const row = db
      .select({ workspace: workspaceColumns })
      .from(sessions)
      .innerJoin(
        workspaces,
        and(eq(sessions.workspace_id, workspaces.id), eq(sessions.project_id, workspaces.project_id)),
      )
      .where(eq(sessions.id, id))
      .get();
    return enrichLocalResource("workspace", links, row?.workspace ?? null);
  },
  listByWorkspace: (workspaceId: string) =>
    enrichLocalResource(
      "session",
      links,
      db
        .select(sessionColumns)
        .from(sessions)
        .innerJoin(
          workspaces,
          and(eq(sessions.workspace_id, workspaces.id), eq(sessions.project_id, workspaces.project_id)),
        )
        .where(eq(sessions.workspace_id, workspaceId))
        .orderBy(sessions.created_at, sessions.id)
        .all(),
    ),
  listLinks: async (projectId: string) =>
    db
      .select({ ...linkColumns, workspace_id: workspaces.id })
      .from(sessions)
      .innerJoin(workspaces, eq(sessions.workspace_id, workspaces.id))
      .where(
        and(eq(workspaces.project_id, projectId), eq(sessions.project_id, projectId), isNull(workspaces.deleted_at)),
      )
      .all(),
  listAllLinks: async () =>
    db
      .select(linkColumns)
      .from(sessions)
      .where(isNotNull(sessions.workspace_id))
      .all()
      .map((row) => ({
        ...row,
        workspace_id: row.workspace_id!,
      })),
  listSessionLinks: async (id: string) =>
    db
      .select(linkColumns)
      .from(sessions)
      .where(and(eq(sessions.id, id), isNotNull(sessions.workspace_id)))
      .all()
      .map((row) => ({ ...row, workspace_id: row.workspace_id! })),
  activeWorkspaceIds: async () =>
    db
      .selectDistinct({ id: sessions.workspace_id })
      .from(sessions)
      .where(and(isNotNull(sessions.workspace_id), inArray(sessions.status, ["in_progress", "awaiting_input"])))
      .all()
      .map(({ id }) => id!),
});
