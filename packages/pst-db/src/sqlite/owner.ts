import { Database } from "bun:sqlite";
import { canonicalJson, type Scope, scopeSchema, storageLimits } from "pst-sync-contracts";
import { addJournal } from "./pending";

// An experimental file belongs to one owner. An arbitrary SQLite file is never a migration input.
// Never-joined owners cannot adopt relay state by reopening under a different mode.
const fileTypes = { relay: 0x50535231, local: 0x50534c31 };
// Only the changed categories need maintenance. A page never scans every ticket.
const totals = `
 CREATE TABLE counts (category TEXT PRIMARY KEY, total INTEGER NOT NULL) WITHOUT ROWID;
 CREATE TRIGGER added AFTER INSERT ON projection BEGIN
   INSERT INTO counts VALUES(new.category,1) ON CONFLICT(category) DO UPDATE SET total=total+1;
 END;
 CREATE TRIGGER removed AFTER DELETE ON projection BEGIN
   UPDATE counts SET total=total-1 WHERE category=old.category;
   DELETE FROM counts WHERE category=old.category AND total=0;
 END;
 CREATE TRIGGER moved AFTER UPDATE OF category ON projection WHEN old.category<>new.category BEGIN
   UPDATE counts SET total=total-1 WHERE category=old.category;
   DELETE FROM counts WHERE category=old.category AND total=0;
   INSERT INTO counts VALUES(new.category,1) ON CONFLICT(category) DO UPDATE SET total=total+1;
 END;
 PRAGMA user_version=2;
`;

export function checkGroups(db: Database) {
  if (db.query("SELECT 1 FROM counts LIMIT 1 OFFSET ?").get(storageLimits.queryLimit))
    throw Error("Projection exceeds group limit");
}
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
 ${totals}
 CREATE TABLE operations (
  seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, request TEXT NOT NULL, envelope TEXT
 );

`;

export function openOwner(
  path: string,
  scope: Scope,
  layout: string,
  upgradeFrom: string | undefined,
  rebuild: (db: Database) => void,
  authority: keyof typeof fileTypes,
) {
  if (authority !== "local" && authority !== "relay") throw Error("Invalid SQLite authority");
  const applicationId = fileTypes[authority];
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
        db.exec(`PRAGMA application_id=${applicationId}`);
        addJournal(db);
        db.run("INSERT INTO owner VALUES(1,?,?,?,0)", [identity, layout, crypto.randomUUID()]);
        return;
      }
      if (app !== applicationId || (version !== 1 && version !== 2 && version !== 3))
        throw Error("Unsupported SQLite record store version");
      const saved = db
        .query<{ scope: string; layout: string }, []>("SELECT scope,layout FROM owner WHERE singleton=1")
        .get();
      if (saved?.scope !== identity) throw Error("Wrong SQLite record owner");
      if (version === 1) {
        db.exec(`DROP INDEX counts; ${totals}
          INSERT INTO counts SELECT category,count(*) FROM projection GROUP BY category;`);
        if (saved.layout === layout) checkGroups(db);
      }
      if (version < 3) addJournal(db);
      if (saved.layout === layout) return;
      if (saved.layout !== upgradeFrom) throw Error("Unexpected projection layout");
      rebuild(db);
      checkGroups(db);
      db.run("UPDATE owner SET layout=?,revision=revision+1", [layout]);
    }).immediate();
    db.exec("PRAGMA journal_mode=WAL");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
