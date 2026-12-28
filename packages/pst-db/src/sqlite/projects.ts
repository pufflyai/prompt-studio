import type { Database } from "bun:sqlite";
import { deriveShorthand } from "../services/projects/derive-shorthand";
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
  const insert = db.query<
    Project,
    [string, string, string, string, string]
  >(`INSERT INTO projects(id,name,shorthand,created_at,updated_at)
  VALUES(?,?,?,?,?) RETURNING *`);
  const rename = db.query<Project, [string, string, string]>(
    "UPDATE projects SET name=?,updated_at=? WHERE id=? AND deleted_at IS NULL RETURNING *",
  );
  const defaults = db.query<
    Project,
    [number, string | null, number, string | null, string, string]
  >(`UPDATE projects SET
  default_agent_id=CASE WHEN ? THEN ? ELSE default_agent_id END,
  default_agent_model=CASE WHEN ? THEN ? ELSE default_agent_model END,
  updated_at=? WHERE id=? AND deleted_at IS NULL RETURNING *`);
  const list = db.query<Project, []>("SELECT * FROM projects WHERE deleted_at IS NULL ORDER BY created_at,id");
  const now = () => new Date().toISOString();
  return {
    list: async () => list.all(),
    async create({ id = crypto.randomUUID(), name }) {
      const stamp = now();
      return insert.get(id, name, deriveShorthand(name), stamp, stamp)!;
    },
    async update(id, { name }) {
      return rename.get(name, now(), id);
    },
    async setDefaults(id, { default_agent_id: a, default_agent_model: m }) {
      return defaults.get(Number(a !== undefined), a ?? null, Number(m !== undefined), m ?? null, now(), id);
    },
    async remove(id) {
      return db
        .transaction(() => {
          if (db.query("SELECT 1 FROM installed WHERE project_id=?").get(id))
            throw Error("Cannot remove an installed project");
          return (
            db.run("UPDATE projects SET deleted_at=? WHERE id=? AND deleted_at IS NULL", [now(), id]).changes === 1
          );
        })
        .immediate();
    },
    async hardDelete(id) {
      // An installed extension may own a separate journal. Its FK refuses
      // deletion until a coordinator can retire the entire project.
      return db.run("DELETE FROM projects WHERE id=?", [id]).changes ? { extensionInstances: [] } : null;
    },
    get: async (id: string) => one.get(id),
    async query(input: PageQuery = {}, excludedIds: string[] = []) {
      const limit = pageLimit(input);
      return queryPage(
        page.all(pageBoundary(input.cursor, "projects") ?? "", JSON.stringify(excludedIds), limit + 1),
        limit,
        "projects",
      );
    },
  } satisfies Projects;
}
