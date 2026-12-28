import type { Database } from "bun:sqlite";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { createExtensionInstancesDBService } from "../services/extension-instances/extension-instances";
import {
  parseProjectExtensionId,
  projectExtensionId,
  projectExtensionRow,
} from "../services/extension-instances/project-extension-row";
import type { createInstalledExtensionSourcesDBService } from "../services/installed-extension-sources/installed-extension-sources";

type Sources = ReturnType<typeof createInstalledExtensionSourcesDBService>;
type Instances = ReturnType<typeof createExtensionInstancesDBService>;
type Source = Awaited<ReturnType<Sources["list"]>>[number];
type SourceRow = Omit<Source, "manifest_json" | "last_error_json"> & {
  manifest_json: string;
  last_error_json: string | null;
};
type Instance = Parameters<typeof projectExtensionRow>[0];
type InstanceRow = Omit<Instance, "enabled" | "config_json" | "diagnostics_json"> & {
  enabled: number;
  config_json: string;
  diagnostics_json: string | null;
};
const now = () => new Date().toISOString();
const decode = (row: SourceRow): Source => ({
  ...row,
  manifest_json: JSON.parse(row.manifest_json),
  last_error_json: row.last_error_json === null ? null : JSON.parse(row.last_error_json),
});
const instance = (row: InstanceRow) =>
  projectExtensionRow({
    ...row,
    enabled: !!row.enabled,
    config_json: JSON.parse(row.config_json),
    diagnostics_json: row.diagnostics_json === null ? null : JSON.parse(row.diagnostics_json),
  });
const nullable = (v: unknown) => (v == null ? null : JSON.stringify(v));

export function createInstallationTables(db: Database) {
  db.exec(`CREATE TABLE sources(
 id TEXT PRIMARY KEY, source_path TEXT NOT NULL UNIQUE,extension_id TEXT NOT NULL,
 install_name TEXT NOT NULL,display_name TEXT NOT NULL,source_kind TEXT NOT NULL CHECK(source_kind='local_path'),
 version TEXT,source_ref TEXT,manifest_json TEXT NOT NULL CHECK(json_valid(manifest_json)),
 source_hash TEXT,loaded_revision TEXT,status TEXT NOT NULL,last_loaded_at TEXT,last_error_json TEXT,
 created_at TEXT NOT NULL,updated_at TEXT NOT NULL
 ) STRICT, WITHOUT ROWID;
 CREATE TABLE installed(
 project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
 extension_ref TEXT NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
 enabled INTEGER NOT NULL CHECK(enabled IN(0,1)),display_name TEXT,
 config_json TEXT NOT NULL CHECK(json_valid(config_json)),diagnostics_json TEXT,
 created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(project_id,extension_ref)
 ) STRICT, WITHOUT ROWID`);
}

function sources(db: Database) {
  const byId = db.query<SourceRow, [string]>("SELECT * FROM sources WHERE id=?");
  const byPath = db.query<SourceRow, [string]>("SELECT * FROM sources WHERE source_path=?");
  const all = db.query<SourceRow, []>("SELECT * FROM sources ORDER BY install_name,id");
  return {
    async register(input) {
      if (input.source_kind !== "local_path" || canonicalExtensionId(input.extension_id) !== input.extension_id)
        throw Error("Expected a current local extension");
      const stamp = now();
      const row = db
        .query<SourceRow, (string | null)[]>(`INSERT INTO sources(
 id,source_path,extension_id,install_name,display_name,source_kind,version,source_ref,manifest_json,source_hash,loaded_revision,status,last_loaded_at,last_error_json,created_at,updated_at)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *`)
        .get(
          crypto.randomUUID(),
          input.source_path,
          input.extension_id,
          input.install_name,
          input.display_name,
          input.source_kind,
          input.version ?? null,
          input.source_ref ?? null,
          JSON.stringify(input.manifest_json ?? {}),
          input.source_hash ?? null,
          input.loaded_revision ?? null,
          input.status ?? "pending",
          input.last_loaded_at ?? null,
          nullable(input.last_error_json),
          stamp,
          stamp,
        );
      return decode(row!);
    },
    async get(id) {
      const row = byId.get(id);
      return row ? decode(row) : null;
    },
    async getBySourcePath(path) {
      const row = byPath.get(path);
      return row ? decode(row) : null;
    },
    async list() {
      return all.all().map(decode);
    },
    async remove(id) {
      return !!db.run("DELETE FROM sources WHERE id=?", [id]).changes;
    },
  } satisfies Pick<Sources, "register" | "get" | "list" | "getBySourcePath" | "remove">;
}

export function instanceExtension(db: Database, id: string) {
  const key = parseProjectExtensionId(id);
  if (!key || id !== projectExtensionId(key.projectId, key.extensionRef)) return null;
  const row = db
    .query<{ extension_id: string }, [string, string]>(
      "SELECT extension_id FROM installed JOIN sources ON extension_ref=id WHERE project_id=? AND extension_ref=?",
    )
    .get(key.projectId, key.extensionRef);
  return row ? { ...key, extensionId: row.extension_id } : null;
}

function instances(db: Database) {
  const one = db.query<InstanceRow, [string, string]>("SELECT * FROM installed WHERE project_id=? AND extension_ref=?");
  const find = (project: string, source: string) => {
    const row = one.get(project, source);
    return row ? instance(row) : null;
  };
  const get = (id: string) => {
    const key = parseProjectExtensionId(id);
    return key && id === projectExtensionId(key.projectId, key.extensionRef)
      ? find(key.projectId, key.extensionRef)
      : null;
  };
  const remove = db.transaction((id: string) => {
    const row = get(id);
    if (!row) return null;
    if (db.query("SELECT 1 FROM preference_owners WHERE scope='project' AND scope_id=?").get(id))
      throw Error("Remove project extension preferences first");
    db.run("DELETE FROM installed WHERE project_id=? AND extension_ref=?", [row.scope_id, row.installed_extension_id]);
    return row;
  });
  return {
    async get(id) {
      return get(id);
    },
    async findByScopeInstalledSource(type, project, source) {
      return type === "project" ? find(project, source) : null;
    },
    async list(filters = {}) {
      if (filters.scope_type && filters.scope_type !== "project") return [];
      const sql = `SELECT * FROM installed WHERE 1=1 ${filters.scope_id ? "AND project_id=?" : ""} ${filters.installed_extension_id ? "AND extension_ref=?" : ""} ORDER BY created_at,project_id,extension_ref`;
      return db
        .query<InstanceRow, string[]>(sql)
        .all(...[filters.scope_id, filters.installed_extension_id].filter((v): v is string => !!v))
        .map(instance);
    },
    async create(input) {
      if (input.scope_type !== "project") throw Error("Extension installations require a project.");
      const stamp = now();
      const row = db
        .query<
          InstanceRow,
          (string | number | null)[]
        >(`INSERT INTO installed(project_id,extension_ref,enabled,display_name,config_json,created_at,updated_at)
 SELECT id,?,?,?,?,?,? FROM projects WHERE id=? AND deleted_at IS NULL RETURNING *`)
        .get(
          input.installed_extension_id,
          Number(input.enabled ?? true),
          input.display_name_override ?? null,
          JSON.stringify(input.config_json ?? {}),
          stamp,
          stamp,
          input.scope_id,
        );
      if (!row) throw Error("Missing project");
      return instance(row);
    },
    async update(id, input) {
      return db
        .transaction(() => {
          const old = get(id);
          if (!old) return null;
          const row = db
            .query<InstanceRow, (string | number | null)[]>(
              `UPDATE installed SET enabled=?,display_name=?,config_json=?,diagnostics_json=?,updated_at=? WHERE project_id=? AND extension_ref=? RETURNING *`,
            )
            .get(
              Number(input.enabled ?? old.enabled),
              input.display_name_override === undefined ? old.display_name_override : input.display_name_override,
              JSON.stringify(input.config_json ?? old.config_json),
              nullable(input.diagnostics_json === undefined ? old.diagnostics_json : input.diagnostics_json),
              now(),
              old.scope_id,
              old.installed_extension_id,
            );
          return instance(row!);
        })
        .immediate();
    },
    async remove(id) {
      return remove.immediate(id);
    },
  } satisfies Pick<Instances, "get" | "list" | "create" | "update" | "remove" | "findByScopeInstalledSource">;
}

export function sqliteInstallations(db: Database) {
  const local = db.query<
    { extension_ref: string },
    [string, string, string]
  >(`SELECT extension_ref FROM installed JOIN sources ON extension_ref=sources.id JOIN projects ON project_id=projects.id
  WHERE project_id=? AND extension_id=? AND source_path=? AND source_kind='local_path'
  AND enabled=1 AND status='loaded' AND deleted_at IS NULL`);
  return {
    installedExtensionSourcesDBService: sources(db),
    extensionInstancesDBService: instances(db),
    enabledLocalSource: (project: string, extension: string, path: string) =>
      local.get(project, extension, path)?.extension_ref,
  };
}
