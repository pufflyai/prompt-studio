import { Database } from "bun:sqlite";
import { closeSync, lstatSync, openSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createBoardTable, sqliteBoardViews } from "./board-views";
import { sqliteExtensionPreferences } from "./extension-preferences";
import { createPreferencesTable, sqlitePreferences } from "./preferences";
import { createProjectTable, sqliteProjects } from "./projects";

// This format belongs to generated, private homes. There is deliberately no
// path discovery, fallback creation, legacy migration or production switch.
const application = 0x50534331;
const version = 3;

function validate(db: Database) {
  if (
    db.query<{ application_id: number }, []>("PRAGMA application_id").get()?.application_id !== application ||
    db.query<{ user_version: number }, []>("PRAGMA user_version").get()?.user_version !== version
  )
    throw Error("Unknown core format");
}

function checkPath(path: string, create: boolean) {
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const file = lstatSync(path + suffix, { throwIfNoEntry: false });
    if (file && (create || !file.isFile() || file.nlink !== 1)) throw Error("Unsafe core file");
    if (!file && !suffix && !create) throw Error("Missing core");
  }
  if (create) closeSync(openSync(path, "wx", 0o600));
  else {
    // The format marker commits before WAL is enabled. Probe that immutable
    // header first. Normal reads can recover a foreign journal or change its SHM.
    const readOnlyUri = 0x01 | 0x40; // SQLITE_OPEN_READONLY | SQLITE_OPEN_URI
    using probe = new Database(`${pathToFileURL(path).href}?immutable=1`, readOnlyUri);
    validate(probe);
  }
}

export function openCore(root: string, mode: "existing" | "create") {
  if (!lstatSync(root).isDirectory()) throw Error("Expected an isolated directory");
  const path = join(root, "core.sqlite");
  checkPath(path, mode === "create");
  const db = new Database(path, { readwrite: true, create: false, strict: true });
  try {
    db.exec("PRAGMA busy_timeout=2500; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL");
    if (mode === "create") {
      db.transaction(() => {
        createProjectTable(db);
        createPreferencesTable(db);
        createBoardTable(db);
        db.exec(`CREATE TABLE installed(project TEXT REFERENCES projects(id) ON DELETE RESTRICT,extension TEXT,
         PRIMARY KEY(project,extension)) STRICT, WITHOUT ROWID;
         PRAGMA application_id=${application};PRAGMA user_version=${version}`);
      }).immediate();
    }
    validate(db);
    if (db.query<{ journal_mode: string }, []>("PRAGMA journal_mode=WAL").get()?.journal_mode !== "wal")
      throw Error("Core requires WAL");
    const projectsDBService = sqliteProjects(db);
    const { access, ...services } = sqlitePreferences(db);
    return {
      db,
      projectsDBService,
      boardViewsDBService: sqliteBoardViews(db, access),
      ...services,
      ...sqliteExtensionPreferences(db, access),
      [Symbol.dispose]() {
        db.close();
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
