import { Database } from "bun:sqlite";
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { sqliteMarkerName } from "../provider";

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

// Extension checking and browser setup can create these caches without starting the API.
// Only inspect the directory entries. The database never follows or imports cached content.
const isStartupCache = (path: string) =>
  lstatSync(path).isDirectory() &&
  readdirSync(path, { withFileTypes: true }).every(
    (entry) =>
      entry.isDirectory() && (entry.name === "extension-browser-install" || entry.name === "extension-revisions"),
  );

// The CLI and desktop open their logs before the database starts. A failed launch
// can also leave its empty lock directory behind.
const startupEntry = (home: string, name: string) => {
  if (name === "cache") return isStartupCache(join(home, name));
  if (name === lockName || name.startsWith(`${lockName}-`)) return true;
  if (name !== "logs.jsonl" && name !== "desktop-runtime.log" && name !== "logs.jsonl.lock") return false;
  const path = join(home, name);
  const entry = lstatSync(path);
  return name !== "logs.jsonl.lock"
    ? entry.isFile() && entry.nlink === 1
    : entry.isDirectory() && readdirSync(path).length === 0;
};

export const inspectSqliteHome = (home: string) => {
  if (home === ":memory:") return;
  const entries = readdirSync(home);
  const marker = join(home, sqliteMarkerName);
  // Converted homes retain the legacy lock inode and downgrade fence. Never
  // admit the original database or a partially moved sidecar alongside SQLite.
  const converted = existsSync(marker) && entries.includes(".pstdio-engine.json");
  if (converted) {
    if (!lstatSync(join(home, "pstdio.db.lock"), { throwIfNoEntry: false })?.isDirectory())
      throw new Error("Missing SQLite conversion fence");
    for (const file of ["app.db", ".pstdio-engine.json", "pstdio.db.lock/sqlite-upgrade.json"]) {
      const entry = lstatSync(join(home, file), { throwIfNoEntry: false });
      if (!entry?.isFile() || entry.nlink !== 1 || !entry.size)
        throw new Error("Missing or damaged converted SQLite home");
    }
    const identity = JSON.parse(readFileSync(join(home, ".pstdio-engine.json"), "utf8"));
    if (identity?.engine !== "sqlite" || identity?.format !== 1 || identity?.baseline !== "0.50")
      throw new Error("Unexpected SQLite engine identity");
  }
  const retained = new Set([
    "pstdio.db.lock",
    "pstdio.db.lock.sqlite",
    "pstdio.db.lock.sqlite-journal",
    "pstdio.db-migration-exports",
  ]);
  if (entries.some((name) => name.startsWith("pstdio.db") && !(converted && retained.has(name))))
    throw new Error(
      "Cannot open an existing PGlite home. Use a separate empty home or complete the offline SQLite upgrade.",
    );
  if (existsSync(marker)) {
    if (!lstatSync(marker).isDirectory() || readdirSync(marker).length)
      throw new Error("Unrecognized SQLite home marker");
    return;
  }
  if (entries.some((name) => !startupEntry(home, name)))
    throw new Error("SQLite requires an empty home on first use. No existing data was converted.");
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
