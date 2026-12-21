import { Database } from "bun:sqlite";
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";

export const sqliteMarkerName = ".pstdio-sqlite-home-v1";
const lockName = "app.db.writer-lock";

export const canonicalSqliteHome = (home: string) => {
  if (home === ":memory:") return home;
  mkdirSync(resolve(home), { recursive: true, mode: 0o700 });
  return realpathSync.native(resolve(home));
};

export const lockSqliteHome = (home: string) => {
  if (home === ":memory:") return () => {};
  const lock = new Database(join(home, lockName), { create: true });
  try {
    lock.exec("PRAGMA busy_timeout = 0; BEGIN IMMEDIATE");
  } catch (error) {
    lock.close();
    throw new Error("app.db is in use — refusing to open it a second time", { cause: error });
  }
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    process.off("exit", release);
    lock.close();
  };
  process.once("exit", release);
  return release;
};

// The CLI opens the default log before the database starts. A failed launch
// can also leave its empty lock directory behind.
const startupEntry = (home: string, name: string) => {
  if (name === lockName || name.startsWith(`${lockName}-`)) return true;
  if (name !== "logs.jsonl" && name !== "logs.jsonl.lock") return false;
  const path = join(home, name);
  const entry = lstatSync(path);
  return name === "logs.jsonl"
    ? entry.isFile() && entry.nlink === 1
    : entry.isDirectory() && readdirSync(path).length === 0;
};

export const inspectSqliteHome = (home: string) => {
  if (home === ":memory:") return;
  const entries = readdirSync(home);
  const marker = join(home, sqliteMarkerName);
  if (entries.some((name) => name.startsWith("pstdio.db")))
    throw new Error(
      "Experimental SQLite requires an explicitly opted-in empty home; existing PGlite homes need the later importer.",
    );
  if (existsSync(marker)) {
    if (!lstatSync(marker).isDirectory() || readdirSync(marker).length)
      throw new Error("Unrecognized experimental SQLite home marker");
    return;
  }
  if (entries.some((name) => !startupEntry(home, name)))
    throw new Error("Experimental SQLite requires an explicitly opted-in empty home; no existing data was converted.");
};

export const admitSqliteHome = (home: string) => {
  inspectSqliteHome(home);
  if (home === ":memory:") return;
  const marker = join(home, sqliteMarkerName);
  if (!existsSync(marker)) {
    // Directory creation is atomic, so a killed first open never leaves a partial marker.
    mkdirSync(marker, { mode: 0o700 });
    // Node cannot open directories for fsync on Windows; that platform still needs power-loss qualification.
    if (process.platform !== "win32") {
      const directory = openSync(home, "r");
      try {
        fsyncSync(directory);
      } finally {
        closeSync(directory);
      }
    }
  }
};
