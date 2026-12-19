import { eq } from "drizzle-orm";
import type { SqliteDbClient as DbClient } from "../db/connection.sqlite";
import { sessions, workspaces } from "../db/schemas.sqlite";
import { sessionColumns } from "./local-columns";
import { workspaceSessionLink } from "./workspace-link";

const validateWorkspace = (db: Pick<DbClient, "select">, projectId: string | null, workspaceId: string) => {
  const [workspace] = db
    .select({ project_id: workspaces.project_id })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .all();
  if (!workspace || workspace.project_id !== projectId)
    throw new Error("Workspace does not belong to the session project.");
};
export const createSessionImportOperations = (db: DbClient) => ({
  importHistorical: (input: { record: Omit<typeof sessions.$inferSelect, "workspace_id">; workspaceId?: string }) =>
    db.transaction((tx) => {
      const [existing] = tx.select(sessionColumns).from(sessions).where(eq(sessions.id, input.record.id)).all();
      if (existing) return { session: existing, created: false, workspaceLink: undefined };
      if (input.workspaceId) validateWorkspace(tx, input.record.project_id, input.workspaceId);
      const [created] = tx
        .insert(sessions)
        .values({ ...input.record, agent_session_id: null, workspace_id: input.workspaceId ?? null })
        .onConflictDoNothing()
        .returning(sessionColumns)
        .all();
      if (!created) {
        const [session] = tx.select(sessionColumns).from(sessions).where(eq(sessions.id, input.record.id)).all();
        return { session: session!, created: false, workspaceLink: undefined };
      }
      return {
        session: created,
        created: true,
        workspaceLink: workspaceSessionLink({ ...created, workspace_id: input.workspaceId ?? null }) ?? undefined,
      };
    }),
});
