import { Database } from "bun:sqlite";
import { canonicalJson, type Scope, scopeSchema } from "pst-sync-contracts";

// An experimental file belongs to one owner. An arbitrary SQLite file is never a migration input.
const applicationId = 0x50535231;
const schema = `
 CREATE TABLE owner (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1), scope TEXT NOT NULL, layout TEXT NOT NULL,
  incarnation TEXT NOT NULL, revision INTEGER NOT NULL
 );
 CREATE TABLE records (id TEXT PRIMARY KEY, body TEXT NOT NULL) WITHOUT ROWID;
 CREATE TABLE projection (
  id TEXT PRIMARY KEY REFERENCES records(id), position TEXT NOT NULL, category TEXT NOT NULL, fields TEXT NOT NULL
 ) WITHOUT ROWID;
 CREATE INDEX page ON projection(position,id);
 CREATE INDEX counts ON projection(category);
 CREATE TABLE operations (
  seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, request TEXT NOT NULL, envelope TEXT
 );
 PRAGMA application_id = ${applicationId};
 PRAGMA user_version = 1;
`;

export function openOwner(
  path: string,
  scope: Scope,
  layout: string,
  upgradeFrom: string | undefined,
  rebuild: (db: Database) => void,
) {
  const identity = canonicalJson(scopeSchema.parse(scope));
  if (!layout) throw Error("Missing projection layout");
  const db = new Database(path, { create: true, strict: true });
  try {
    db.exec("PRAGMA busy_timeout=1000; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL");
    db.transaction(() => {
      const app = db.query<{ application_id: number }, []>("PRAGMA application_id").get()!.application_id;
      const version = db.query<{ user_version: number }, []>("PRAGMA user_version").get()!.user_version;
      if (!app && !version && !db.query("SELECT 1 FROM sqlite_schema LIMIT 1").get()) {
        db.exec(schema);
        db.run("INSERT INTO owner VALUES(1,?,?,?,0)", [identity, layout, crypto.randomUUID()]);
        return;
      }
      if (app !== applicationId || version !== 1) throw Error("Unsupported SQLite record store version");
      const saved = db
        .query<{ scope: string; layout: string }, []>("SELECT scope,layout FROM owner WHERE singleton=1")
        .get();
      if (saved?.scope !== identity) throw Error("Wrong SQLite record owner");
      if (saved.layout === layout) return;
      if (saved.layout !== upgradeFrom) throw Error("Unexpected projection layout");
      rebuild(db);
      db.run("UPDATE owner SET layout=?,revision=revision+1", [layout]);
    }).immediate();
    db.exec("PRAGMA journal_mode=WAL");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
