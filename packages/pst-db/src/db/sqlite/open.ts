import { Database } from "bun:sqlite";
import {
  closeSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isLocaleQueryText } from "pst-sync/records";

import { createDeferredDocumentSweep } from "../../services/extension-storage/document-file-retention";
import { attachFiles, idleCollection } from "../attach-files";
import { scheduleCleanup } from "../dead-row-cleanup";
import { acquirePgliteLock as acquireHomeLock } from "../pglite-lock";
import { retainCurrentStorage } from "../retired-storage-cleanup";
import { timestampSortKey } from "../schemas/iso-timestamp";
import { client } from "./driver";
import { type Connection, execute } from "./requests";
import { applicationId, initialize, verifySchema, version } from "./schema";

function regularFile(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat?.isDirectory())
    throw Error(
      "SQLite requires a private file. Keep this directory intact. For a PGlite home, use the previous release or convert a separate, closed backup offline.",
    );
  if (stat && (!stat.isFile() || stat.nlink !== 1))
    throw Error("SQLite requires a private file. Refusing linked or special file.");
  return stat !== undefined;
}

function verifyFile(path: string) {
  const exists = regularFile(path);
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    if (regularFile(path + suffix) && !exists) throw Error("Orphaned SQLite sidecar");
  }
  if (!exists) {
    const name = basename(path);
    const related = readdirSync(dirname(path)).some(
      (file) =>
        file.startsWith(`${name}-`) ||
        (file.startsWith(`${name}.`) && file !== `${name}.lock` && !file.startsWith(`${name}.lock.sqlite`)),
    );
    if (related)
      throw Error("Existing database recovery files detected. Restore the backup before opening a new home.");
    return false;
  }
  const header = Buffer.alloc(100);
  const fd = openSync(path, "r");
  try {
    if (
      readSync(fd, header) !== 100 ||
      header.toString("ascii", 0, 16) !== "SQLite format 3\0" ||
      header.readUInt32BE(68) !== applicationId ||
      header.readUInt32BE(60) !== version
    )
      throw Error("Unrecognized Prompt Studio SQLite database or schema version");
  } finally {
    closeSync(fd);
  }
  return true;
}

// A crash during first creation must never leave a partial database at
// the application path. Only an empty schema is built in this private directory.
function publishEmptyDatabase(path: string) {
  const stage = mkdtempSync(join(dirname(path), ".pstdio-init-"));
  try {
    const file = join(stage, "schema");
    const db = new Database(file, { create: true, readwrite: true, strict: true });
    try {
      db.exec("PRAGMA foreign_keys=ON;PRAGMA synchronous=FULL");
      initialize(db);
    } finally {
      db.close(true);
    }
    if (verifyFile(path)) throw Error("Database already exists");
    renameSync(file, path);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

function homeLock(path: string) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  for (const suffix of ["", "-journal", "-wal", "-shm"]) regularFile(`${path}.lock.sqlite${suffix}`);
  return acquireHomeLock(path);
}

type OpenOptions = { path: string; onLocked?: () => void };
export async function openWorkerFile(
  options: OpenOptions & {
    storageRoot?: string;
    onPhase?: (phase: import("../connection.pglite").DbOpenPhase) => void;
  },
) {
  if (options.path === ":memory:") return openFile(options);
  const requested = resolve(options.path);
  const release = homeLock(requested);
  let path: string;

  try {
    path = join(realpathSync.native(dirname(requested)), basename(requested));
    options.onLocked?.();
    if (
      !lstatSync(path, { throwIfNoEntry: false }) &&
      lstatSync(path + ".reimport-0.49", { throwIfNoEntry: false })?.isDirectory()
    ) {
      const { recoverBatchHome } = await import("../batch-reimport-home");
      await recoverBatchHome(path);
    }
    const current = lstatSync(path, { throwIfNoEntry: false });
    if (current?.isDirectory() || (!current && lstatSync(path + ".before-sqlite", { throwIfNoEntry: false }))) {
      const { upgradeInstalled } = await import("./installed-upgrade");
      await upgradeInstalled(path, { storageRoot: options.storageRoot, onPhase: options.onPhase });
    }
  } catch (error) {
    release();
    throw error;
  }
  return openLockedFile({ path }, release);
}

export function openFile(options: OpenOptions) {
  const path = options.path === ":memory:" ? options.path : resolve(options.path);
  return openLockedFile({ ...options, path }, path === ":memory:" ? () => {} : homeLock(path));
}

function openLockedFile(options: OpenOptions, release: () => void) {
  const path = options.path;
  const memory = path === ":memory:";
  let database: Database | undefined;
  let checkpoint = false;
  function dispose() {
    try {
      try {
        if (checkpoint && database?.query("PRAGMA wal_checkpoint(TRUNCATE)").values()[0]?.[0] !== 0)
          throw Error("SQLite checkpoint busy");
      } finally {
        database?.close(true);
      }
    } finally {
      release();
    }
  }
  try {
    const exists = !memory && verifyFile(path);
    options.onLocked?.();
    if (!exists && !memory) publishEmptyDatabase(path);
    const sqlite = new Database(path, { create: memory, readwrite: true, strict: true });
    database = sqlite;
    sqlite.exec("PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;PRAGMA synchronous=FULL");
    if (memory) initialize(sqlite);
    else if (exists) verifySchema(sqlite);
    if (
      sqlite.query("PRAGMA application_id").values()[0]?.[0] !== applicationId ||
      sqlite.query("PRAGMA user_version").values()[0]?.[0] !== version
    )
      throw Error("Unexpected SQLite database or schema version");
    if (!memory && sqlite.query("PRAGMA journal_mode=WAL").values()[0]?.[0] !== "wal")
      throw Error("SQLite requires WAL mode on disk");
    sqlite.function("json_equal", (a, b) => Number(isDeepStrictEqual(JSON.parse(String(a)), JSON.parse(String(b)))));
    sqlite.function("merge_objects", (base, patch) =>
      JSON.stringify({ ...JSON.parse(String(base)), ...JSON.parse(String(patch)) }),
    );
    sqlite.function("array_contains", (data, item) => Number(JSON.parse(String(data)).includes(item)));
    sqlite.function("unicode_lower", (text) => (text === null ? null : String(text).toLowerCase()));
    sqlite.function("greatest", { varargs: true }, (...values) =>
      values.reduce((best, value) => (best === null || (value !== null && value > best) ? value : best), null),
    );
    sqlite.function("next_run_start", (time, last) => {
      const now = `${timestampSortKey(String(time))}Z`;
      if (last === null) return now;
      const previous = timestampSortKey(String(last));
      const next = `${new Date(Date.parse(`${previous}Z`) + 1).toISOString().slice(0, -1) + previous.slice(-3)}Z`;
      return now > next ? now : next;
    });
    sqlite.function("decode_text", (hex) => {
      if (typeof hex !== "string") return null;
      const value = Buffer.from(hex, "hex").toString("utf16le");
      return isLocaleQueryText(value) ? value : null;
    });
    sqlite.function("decode", (data, format) => {
      if (data === null) return null;
      if (typeof data !== "string" || format !== "hex") throw Error("Unsupported binary payload");
      return Buffer.from(data, "hex");
    });
    sqlite.function("starts_with", (value, prefix) =>
      value === null || prefix === null ? null : Number(String(value).startsWith(String(prefix))),
    );
    checkpoint = !memory;
    return { sqlite, dispose, path };
  } catch (error) {
    dispose();
    throw error;
  }
}

// Offline tooling needs direct access to the staged file. The application uses the worker.
export function createSqliteDb(options: { path: string; onLocked?: () => void }) {
  const { sqlite, dispose, path } = openFile(options);
  return attachConnection(path, { local: sqlite, send: (request) => execute(sqlite, request) }, dispose);
}

export function attachConnection(path: string, connection: Connection, dispose: () => void | Promise<void>) {
  const memory = path === ":memory:";
  const { db, drain } = client(connection);
  const { indexNodes, startCollector } = attachFiles(db, path);
  startCollector();
  let closing: Promise<void> | undefined;
  let stop: (() => Promise<void>) | undefined;
  function startCleanup(isQuiet: () => boolean, onError: (error: unknown) => void) {
    if (closing) throw Error("Database closing");
    if (stop) return stop;
    if (memory) return async () => {};
    const sweep = createDeferredDocumentSweep(db);
    const files = idleCollection(db, indexNodes);
    const cancel = scheduleCleanup(isQuiet, onError, async (interrupted) => {
      await sweep.run(interrupted);
      await files.run(interrupted);
      if (!interrupted()) await retainCurrentStorage(db, interrupted);
    });
    let stopped: Promise<void> | undefined;
    stop = () =>
      (stopped ??= cancel().then(async () => {
        await sweep.close().finally(files.close);
      }));
    return stop;
  }
  return {
    db,
    path,
    startCleanup,
    close: () => (closing ??= (stop?.() ?? Promise.resolve()).finally(drain).finally(dispose)),
  };
}
