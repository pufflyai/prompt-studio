import { eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import {
  files,
  installed_extension_sources,
  notifications,
  project_extensions,
  projects,
  sessions,
  workspaces,
} from "../db/schemas.sqlite";
import type { CoreClient } from "../sqlite-services/client";
import { projectExtensionRow } from "./instance-row";
import { fileColumns, sessionColumns, workspaceColumns } from "./local-columns";
import type { LocalResourceLinks } from "./local-resource-links";
import { enrichLocalResource } from "./resource-views";
import { readSqliteStoredSettings } from "./settings";
import { workspaceSessionLink } from "./workspace-link";

const localTables = { notifications, sessions, workspaces, files, projects, installed_extension_sources };
type LocalTable = keyof typeof localTables;
type Deletion = { table: LocalTable | "workspace_sessions"; id: string };

const collectLocalDeletes = (db: CoreClient, root: LocalTable, id: string) => {
  const table = localTables[root];
  if (!db.select({ id: table.id }).from(table).where(eq(table.id, id)).get()) return [];
  if (root !== "projects" && root !== "sessions" && root !== "workspaces") return [{ table: root, id }];
  const removedSessions =
    root === "workspaces"
      ? []
      : db
          .select({ id: sessions.id, workspace_id: sessions.workspace_id })
          .from(sessions)
          .where(root === "sessions" ? eq(sessions.id, id) : eq(sessions.project_id, id))
          .all();
  const removedWorkspaces =
    root === "sessions"
      ? []
      : db
          .select({ id: workspaces.id })
          .from(workspaces)
          .where(root === "workspaces" ? eq(workspaces.id, id) : eq(workspaces.project_id, id))
          .all();
  const linkedSessions = new Set(removedSessions.filter((row) => row.workspace_id).map((row) => row.id));
  for (let offset = 0; offset < removedWorkspaces.length; offset += 200) {
    const ids = removedWorkspaces.slice(offset, offset + 200).map((row) => row.id);
    for (const row of db.select({ id: sessions.id }).from(sessions).where(inArray(sessions.workspace_id, ids)).all())
      linkedSessions.add(row.id);
  }
  const deleted: Deletion[] = [...linkedSessions].map((id) => ({ table: "workspace_sessions", id }));
  deleted.push(...removedSessions.map(({ id }) => ({ table: "sessions" as const, id })));
  deleted.push(...removedWorkspaces.map(({ id }) => ({ table: "workspaces" as const, id })));
  if (root === "projects") {
    for (const name of ["notifications", "files"] as const)
      deleted.push(
        ...db
          .select({ id: localTables[name].id })
          .from(localTables[name])
          .where(eq(localTables[name].project_id, id))
          .all()
          .map(({ id }) => ({ table: name, id })),
      );
    deleted.push({ table: "projects", id });
  }
  return deleted;
};

/** Local metadata snapshot; Records-backed views and private history are composed by their owners. */
export const createSqliteSyncState = (db: SqliteDbClient, links: LocalResourceLinks) => ({
  projectIds: async () =>
    db
      .select({ id: projects.id })
      .from(projects)
      .where(isNull(projects.deleted_at))
      .orderBy(projects.id)
      .all()
      .map(({ id }) => id),
  getFullState: async () => {
    const state = db.transaction((tx) => {
      const localSessions = tx.select(sessionColumns).from(sessions).all();
      const memberships = tx
        .select({ id: sessions.id, workspace_id: sessions.workspace_id, created_at: sessions.created_at })
        .from(sessions)
        .where(isNotNull(sessions.workspace_id))
        .all();
      const settings = readSqliteStoredSettings(tx);
      return {
        projects: tx.select().from(projects).where(isNull(projects.deleted_at)).all(),
        installed_extension_sources: tx.select().from(installed_extension_sources).all(),
        notifications: tx.select().from(notifications).all(),
        sessions: localSessions,
        workspaces: tx.select(workspaceColumns).from(workspaces).where(isNull(workspaces.deleted_at)).all(),
        files: tx.select(fileColumns).from(files).all(),
        extension_instances: tx.select().from(project_extensions).all().map(projectExtensionRow),
        workspace_sessions: memberships.map(workspaceSessionLink).filter((row) => row !== null),
        settings: settings ? [settings] : [],
      };
    });
    return {
      ...state,
      sessions: await enrichLocalResource("session", links, state.sessions),
      workspaces: await enrichLocalResource("workspace", links, state.workspaces),
    };
  },
  cascadeDeletes: async (table: LocalTable, id: string) => db.transaction((tx) => collectLocalDeletes(tx, table, id)),
});
