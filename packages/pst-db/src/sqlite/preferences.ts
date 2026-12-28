import type { Database } from "bun:sqlite";
import type {
  createPreferencesDBService,
  PreferenceInput,
  PreferenceKey,
  PreferenceOwner,
} from "../services/preferences/preferences";
import { defaults, owner, type Settings, settingsValues } from "../services/settings/settings-values";

type Preferences = ReturnType<typeof createPreferencesDBService>;
type Preference = Awaited<ReturnType<Preferences["set"]>>;
type Row = Omit<Preference, "value"> & { value: string };
const decode = ({ value, ...rest }: Row): Preference => ({ ...rest, value: JSON.parse(value) });
const where = "scope=? AND scope_id=? AND extension_id=?";
const scope = ({ scope, scope_id, extension_id }: PreferenceOwner) => [scope, scope_id, extension_id] as const;
const key = (input: PreferenceKey) => [...scope(input), input.key] as const;

export function createPreferencesTable(db: Database) {
  db.exec(`CREATE TABLE preferences(
 scope TEXT NOT NULL CHECK(scope IN ('global','user','project','device','workspace','session','resource')),
 scope_id TEXT NOT NULL, extension_id TEXT NOT NULL,key TEXT NOT NULL,
 sync TEXT NOT NULL CHECK(sync IN ('team','personal','device')),
 value TEXT NOT NULL CHECK(json_valid(value)), project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
 updated_at TEXT NOT NULL,PRIMARY KEY(scope,scope_id,extension_id,key)
 ) STRICT, WITHOUT ROWID`);
}

export function sqlitePreferences(db: Database) {
  const read = db.query<Row, [string, string, string, string]>(`SELECT * FROM preferences WHERE ${where} AND key=?`);
  const list = db.query<Row, [string, string, string]>(`SELECT * FROM preferences WHERE ${where} ORDER BY key`);
  const remove = db.query(`DELETE FROM preferences WHERE ${where} AND key=?`);
  const insert =
    "INSERT INTO preferences(scope,scope_id,extension_id,key,sync,value,project_id,updated_at) VALUES(?,?,?,?,?,?,?,?)";
  const upsert = db.query<Row, [string, string, string, string, string, string, string | null, string]>(`${insert}
 ON CONFLICT(scope,scope_id,extension_id,key) DO UPDATE SET sync=excluded.sync,value=excluded.value,
 project_id=excluded.project_id,updated_at=excluded.updated_at RETURNING *`);
  const now = () => new Date().toISOString();
  const write = (input: PreferenceInput) =>
    decode(
      upsert.get(
        ...key(input),
        input.sync,
        JSON.stringify(input.value ?? null),
        input.project_id ?? null,
        input.updated_at ?? now(),
      )!,
    );
  const preferencesDBService = {
    async get(input) {
      const row = read.get(...key(input));
      return row ? decode(row) : null;
    },
    async list(input) {
      return list.all(...scope(input)).map(decode);
    },
    async set(input) {
      return write(input);
    },
    async remove(input) {
      return remove.run(...key(input)).changes === 1;
    },
  } satisfies Preferences;
  const init = db.query(`${insert} ON CONFLICT(scope,scope_id,extension_id,key) DO NOTHING`);
  const ensure = (name: string, value: string) =>
    init.run(...scope(owner), name, "device", JSON.stringify(value), null, now());
  const environmentDBService = {
    async get() {
      const address = key({ ...owner, key: "environment_id" });
      const stored = read.get(...address);
      if (!stored) ensure("environment_id", crypto.randomUUID());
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
  return { preferencesDBService, settingsDBService, environmentDBService };
}
