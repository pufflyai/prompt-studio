import { and, asc, eq, gt, isNull, notInArray } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { project_extensions, projects } from "../db/schemas.sqlite";
import type { CoreClient } from "../sqlite-services/client";
import { dropProjectHistoryChanges } from "../sqlite-services/history-changes";
import { createSqliteProjectsService } from "../sqlite-services/projects";
import { dropProjectResourceRemovals } from "../sqlite-services/resource-removals";
import { projectExtensionRow } from "./instance-row";
import { createProjectFileOperations, type ProjectFiles } from "./project-files";
import { type PageQuery, pageBoundary, pageLimit, queryPage } from "./query-page";
import { dropSessionLogs } from "./session-events";

// Capture the exact public child identities before the FK cascade, for committed UI removals.
const dropRow = (db: CoreClient, id: string) =>
  db.transaction(
    (tx) => {
      const instances = tx.select().from(project_extensions).where(eq(project_extensions.project_id, id)).all();
      const deleted = tx.delete(projects).where(eq(projects.id, id)).returning({ id: projects.id }).get();
      if (deleted) {
        dropProjectHistoryChanges(tx, id);
        dropProjectResourceRemovals(tx, id);
        dropSessionLogs(tx, id);
      }
      return deleted ? { extensionInstances: instances.map(projectExtensionRow) } : null;
    },
    { behavior: "immediate" },
  );

export const createSqliteProjectsAppService = (db: SqliteDbClient, files?: ProjectFiles) => {
  const pending = files && createProjectFileOperations(db, files, dropRow);
  const local = createSqliteProjectsService(db);
  return {
    create: pending?.create ?? (async (input: Parameters<typeof local.create>[0]) => local.create(input)),
    get: async (id: string) => local.get(id),
    list: async () => local.list(),
    update: async (id: string, input: { name: string }) => local.update(id, input),
    remove: async (id: string) => (pending ? !!(await pending.hardDelete(id)) : local.remove(id)),
    setDefaults: async (id: string, input: { default_agent_id?: string | null; default_agent_model?: string | null }) =>
      local.update(id, input),
    query: async (input: PageQuery = {}, excludedIds: string[] = []) => {
      const limit = pageLimit(input);
      const boundary = pageBoundary(input.cursor, "projects");
      const rows = db
        .select()
        .from(projects)
        .where(
          and(
            isNull(projects.deleted_at),
            boundary ? gt(projects.id, boundary) : undefined,
            excludedIds.length ? notInArray(projects.id, excludedIds) : undefined,
          ),
        )
        .orderBy(asc(projects.id))
        .limit(limit + 1)
        .all();
      return queryPage(rows, limit, "projects");
    },
    hardDelete: pending?.hardDelete ?? (async (id: string) => dropRow(db, id)),
    recoverProjectFiles: async () => pending?.recover(),
  };
};
