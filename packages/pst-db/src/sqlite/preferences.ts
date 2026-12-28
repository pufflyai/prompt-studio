import type { Database } from "bun:sqlite";
import { parseProjectExtensionId, projectExtensionId } from "../services/extension-instances/project-extension-row";
import type {
  createPreferencesDBService,
  PreferenceInput,
  PreferenceKey,
  PreferenceOwner,
} from "../services/preferences/preferences";
import { defaults, owner, type Settings, settingsValues } from "../services/settings/settings-values";

type Preferences = ReturnType<typeof createPreferencesDBService>;
export type Preference = Awaited<ReturnType<Preferences["set"]>>;
export type Row = Omit<Preference, "value"> & { value: string };
export const decode = ({ value, ...rest }: Row): Preference => ({ ...rest, value: JSON.parse(value) });
const where = "scope=? AND scope_id=? AND extension_id=?";
const scope = ({ scope, scope_id, extension_id }: PreferenceOwner) => [scope, scope_id, extension_id] as const;
const key = (input: PreferenceKey) => [...scope(input), input.key] as const;

export function createPreferencesTable(db: Database) {
  db.exec(`CREATE TABLE preference_owners(
 id INTEGER PRIMARY KEY,
 scope TEXT NOT NULL CHECK(scope IN ('global','user','project','device','workspace','session','resource')),
 scope_id TEXT NOT NULL, extension_id TEXT NOT NULL,project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
 CHECK(scope NOT IN ('project','device') OR project_id IS NOT NULL), UNIQUE(scope,scope_id,extension_id)
 ) STRICT;
 CREATE INDEX preference_projects ON preference_owners(project_id) WHERE project_id IS NOT NULL;
 CREATE TABLE preferences(
 owner INTEGER NOT NULL REFERENCES preference_owners(id) ON DELETE CASCADE,
 key TEXT NOT NULL,sync TEXT NOT NULL CHECK(sync IN ('team','personal','device')),
 value TEXT NOT NULL CHECK(json_valid(value)),updated_at TEXT NOT NULL,PRIMARY KEY(owner,key)
 ) STRICT, WITHOUT ROWID`);
}

function projectFor(db: Database, input: PreferenceInput) {
  let project: string | null = null;
  if (input.scope === "project") {
    const instance = parseProjectExtensionId(input.scope_id);
    if (instance) {
      if (
        input.scope_id !== projectExtensionId(instance.projectId, instance.extensionRef) ||
        input.extension_id !== instance.extensionRef ||
        !db
          .query("SELECT 1 FROM installed WHERE project=? AND extension=?")
          .get(instance.projectId, instance.extensionRef)
      )
        throw Error("Unknown extension instance");
      project = instance.projectId;
    } else project = input.scope_id;
  } else if (input.scope === "device") {
    // This host only supports device values attached to a live project.
    project = input.scope_id;
  } else if (input.scope !== "user" && input.scope !== "global") throw Error("Unsupported preference scope");
  if (project !== null && !db.query("SELECT 1 FROM projects WHERE id=? AND deleted_at IS NULL").get(project))
    throw Error("Missing preference project");
  if (input.project_id !== undefined && input.project_id !== project) throw Error("Preference project mismatch");
  return project;
}

export function sqlitePreferences(db: Database) {
  const select = `SELECT scope,scope_id,extension_id,project_id,key,sync,value,updated_at
  FROM preference_owners JOIN preferences ON owner=id WHERE ${where}`;
  const read = db.query<Row, [string, string, string, string]>(`${select} AND key=?`);
  const list = db.query<Row, [string, string, string]>(`${select} ORDER BY key`);
  const drop = db.query<{ owner: number }, [string, string, string, string]>(
    `DELETE FROM preferences WHERE owner=(SELECT id FROM preference_owners WHERE ${where}) AND key=? RETURNING owner`,
  );
  const prune = db.query(
    "DELETE FROM preference_owners WHERE id=? AND NOT EXISTS (SELECT 1 FROM preferences WHERE owner=?)",
  );
  const remove = db.transaction((input: PreferenceKey) => {
    const row = drop.get(...key(input));
    if (!row) return false;
    prune.run(row.owner, row.owner);
    return true;
  });
  const find = db.query<{ id: number; project_id: string | null }, [string, string, string]>(
    `SELECT id,project_id FROM preference_owners WHERE ${where}`,
  );
  const create = db.query<{ id: number }, [string, string, string, string | null]>(
    "INSERT INTO preference_owners(scope,scope_id,extension_id,project_id) VALUES(?,?,?,?) RETURNING id",
  );
  const upsert = db.query(`INSERT INTO preferences(owner,key,sync,value,updated_at) VALUES(?,?,?,?,?)
  ON CONFLICT(owner,key) DO UPDATE SET sync=excluded.sync,value=excluded.value,updated_at=excluded.updated_at`);
  const now = () => new Date().toISOString();
  // Hold the writer across owner resolution and the value change. Every key
  // under the same owner has one lifetime, including writes that omit project_id.
  const write = (input: PreferenceInput) => {
    const existing = find.get(...scope(input));
    const project = projectFor(db, input);
    if (existing && existing.project_id !== project) throw Error("Preference owner changed");
    const id = existing?.id ?? create.get(...scope(input), project)!.id;
    upsert.run(id, input.key, input.sync, JSON.stringify(input.value ?? null), input.updated_at ?? now());
    return decode(read.get(...key(input))!);
  };
  const set = db.transaction(write);
  const lookup = (input: PreferenceKey) => {
    const row = read.get(...key(input));
    return row ? decode(row) : null;
  };
  const preferencesDBService = {
    async get(input) {
      return lookup(input);
    },
    async list(input) {
      return list.all(...scope(input)).map(decode);
    },
    async set(input) {
      return set.immediate(input);
    },
    async remove(input) {
      return remove.immediate(input);
    },
  } satisfies Preferences;
  const ensure = (name: string, value: string) => {
    const input = { ...owner, key: name };
    if (!read.get(...key(input))) write({ ...input, sync: "device", value });
  };
  const initialize = db.transaction(ensure);
  const environmentDBService = {
    async get() {
      const address = key({ ...owner, key: "environment_id" });
      const stored = read.get(...address);
      if (!stored) initialize.immediate("environment_id", crypto.randomUUID());
      const environmentId = decode(stored ?? read.get(...address)!).value;
      if (typeof environmentId !== "string" || !environmentId) throw Error("Invalid environment identity");
      return { environmentId };
    },
  };
  const stored = () => settingsValues(list.all(...scope(owner)).map(decode));
  const patch = db.transaction((input: Partial<Settings>) => {
    ensure("settings_created_at", now());
    for (const name of Object.keys(defaults) as (keyof Settings)[]) {
      if (input[name] !== undefined) write({ ...owner, key: name, value: input[name], sync: "device" });
    }
    return stored()!;
  });
  const settingsDBService = {
    async getStored() {
      return stored();
    },
    async get() {
      return stored() ?? patch.immediate({});
    },
    async update(input: Partial<Settings>) {
      return patch.immediate(input);
    },
  };
  return {
    preferencesDBService,
    settingsDBService,
    environmentDBService,
    access: { lookup, write, remove: remove.immediate },
  };
}
