import type { Database } from "bun:sqlite";
import type { createProjectsDBService } from "../services/projects/projects";
import { type PageQuery, pageBoundary, pageLimit, queryPage } from "../services/query-page";

type Projects = ReturnType<typeof createProjectsDBService>;
type Project = NonNullable<Awaited<ReturnType<Projects["get"]>>>;

export function createProjectTable(db: Database) {
  db.exec(`CREATE TABLE projects(
 id TEXT PRIMARY KEY, name TEXT NOT NULL, shorthand TEXT NOT NULL,
 default_agent_id TEXT,default_agent_model TEXT,startup_script TEXT,
 created_at TEXT NOT NULL,updated_at TEXT NOT NULL,deleted_at TEXT
 ) STRICT, WITHOUT ROWID`);
}

// Match the project API's keyset cursor. Hidden projects must be excluded
// before applying the limit, including on the last page.
export function sqliteProjects(db: Database) {
  const one = db.query<Project, [string]>("SELECT * FROM projects WHERE id=? AND deleted_at IS NULL");
  const page = db.query<Project, [string, string, number]>(`SELECT * FROM projects
 WHERE deleted_at IS NULL AND id>? AND id NOT IN (SELECT value FROM json_each(?))
 ORDER BY id LIMIT ?`);
  return {
    get: async (id: string) => one.get(id),
    async query(input: PageQuery = {}, excludedIds: string[] = []) {
      const limit = pageLimit(input);
      return queryPage(
        page.all(pageBoundary(input.cursor, "projects") ?? "", JSON.stringify(excludedIds), limit + 1),
        limit,
        "projects",
      );
    },
  };
}
