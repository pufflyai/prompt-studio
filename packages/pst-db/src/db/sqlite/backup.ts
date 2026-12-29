import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { closeSync, constants, openSync, readSync } from "node:fs";
import { copyFile, link, lstat, mkdir, open, readdir, realpath } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { flushDirectory } from "../pglite-home-recovery";

const database = "pstdio.db";
export async function assertClosed(root: string, direction: "upgrade" | "rollback") {
  if ((await realpath(root)) !== resolve(root)) throw Error("Expected a physical backup directory");
  const files = await readdir(root);
  for (const sidecar of ["-journal", ".lock.sqlite-journal"])
    if (files.includes(database + sidecar)) throw Error(`Close the source before taking a backup (${sidecar})`);
  const file = join(root, database);
  const stat = await lstat(file);
  const wal = files.includes(`${database}-wal`);
  if ((wal || files.includes(`${database}-shm`)) && direction !== "rollback")
    throw Error("Unexpected SQLite sidecars in a legacy backup");
  if (direction === "rollback") {
    if (!stat.isFile() || stat.nlink !== 1) throw Error("Expected a closed SQLite file");
    if (wal && (await lstat(`${file}-wal`)).size !== 0)
      throw Error("Close SQLite and take a checkpointed backup before rollback");
    return;
  }
  if (!stat.isDirectory() || (await readdir(file)).includes("postmaster.pid"))
    throw Error("Expected a closed PGlite backup");
  await verifyCleanControl(file);
}

export async function verifyCleanControl(databasePath: string) {
  const path = join(databasePath, "global", "pg_control");
  if ((await realpath(path)) !== path || !(await lstat(path)).isFile()) throw Error("Unsafe control file");
  const handle = await open(path, "r");
  try {
    const header = Buffer.alloc(24);
    // PGlite 0.4 ships the little-endian PostgreSQL 17 control format.
    // Reject other layouts, in-progress recovery and unclean shutdowns.
    if (
      (await handle.read(header)).bytesRead !== header.length ||
      header.readUInt32LE(8) !== 1700 ||
      header.readUInt32LE(16) !== 1
    )
      throw Error("Expected a cleanly shut down PostgreSQL 17 backup");
  } finally {
    await handle.close();
  }
}

// Conversion runs on the database worker or in the offline CLI. Reuse one
// bounded read buffer instead of scheduling a stream per referenced version.
// The buffer never crosses an await or escapes the hash update.
let buffer: Buffer | undefined;
export function digest(file: string) {
  const hash = createHash("sha256");
  buffer ??= Buffer.allocUnsafe(256 * 1024);
  const block = buffer;
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    for (;;) {
      const n = readSync(fd, block, 0, block.length, null);
      if (!n) return hash.digest("hex");
      hash.update(block.subarray(0, n));
    }
  } finally {
    closeSync(fd);
  }
}

// The source stays read-only. Recheck its complete inventory before publication.
export async function inventory(root: string, copy?: string) {
  const entries = new Map<string, string>();
  const linked = new Map<string, number>();
  async function visitFile(id: string, file: string, stat: import("node:fs").Stats) {
    if (!stat.isFile()) throw Error("Backup contains links or special files");
    const original = attachmentSource(id);
    const hash = digest(file);
    if (stat.nlink !== 1) trackBackupLink(linked, id, original, stat, hash);
    entries.set(id, hash);
    if (original && entries.get(original) !== hash) throw Error("Readable attachment does not match stored bytes");
    if (copy) await copyEntry(copy, id, file, hash, original);
  }
  async function visit(relative: string) {
    const folder = join(root, relative);
    const names = (await readdir(folder)).sort();
    for (const name of names) {
      const id = join(relative, name);
      // Closing another descriptor on the lock inode can drop POSIX process locks.
      if (id === "pstdio.db.lock.sqlite") continue;
      const file = join(root, id);
      const stat = await lstat(file);
      if (stat.isDirectory()) {
        entries.set(id + sep, "");
        if (copy) await mkdir(join(copy, id), { mode: 0o700 });
        await visit(id);
        continue;
      }
      await visitFile(id, file, stat);
    }
    if (copy) await flushDirectory(join(copy, relative));
  }
  await visit("");
  if ([...linked.values()].some((count) => count !== 0)) throw Error("File has links outside its backup group");
  return entries;
}

// A clean shutdown on macOS can leave an empty WAL and shared memory.
// Hold the existing home fence throughout the copy. Never create it on input.
export async function lockBackup(root: string) {
  const path = join(root, `${database}.lock.sqlite`);
  if (!(await readdir(root)).includes(`${database}.lock.sqlite`)) return () => {};
  const stat = await lstat(path);
  if (!stat.isFile() || stat.nlink !== 1) throw Error("Unsafe home fence");
  const lock = new Database(path, { readwrite: true, create: false });
  try {
    lock.exec("PRAGMA journal_mode=MEMORY;BEGIN IMMEDIATE");
  } catch (error) {
    lock.close();
    throw Error("Close the source before taking a backup", { cause: error });
  }
  return () => lock.close(true);
}

async function copyVerified(file: string, target: string, hash: string) {
  await copyFile(file, target, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
  const out = await open(target, process.platform === "win32" ? "r+" : "r");
  try {
    if (hash !== digest(target)) throw Error("Backup copy mismatch");
    await out.sync();
  } finally {
    await out.close();
  }
}

// Session attachments have a human-readable hard link next to the
// canonical upload. Recreate it inside the copy, even on flattened backups.
function attachmentSource(id: string) {
  const [storage, files, project, dir, name, ...extra] = id.split(sep);
  if (
    storage !== "storage" ||
    files !== "files" ||
    !project ||
    !dir ||
    !name ||
    extra.length ||
    !dir.endsWith(".readable")
  )
    return;
  const canonical = dir.slice(0, -".readable".length);
  if (!/^[a-zA-Z0-9_-]+$/.test(canonical)) throw Error("Invalid readable attachment");
  return join(storage, files, project, canonical);
}

// Published bundles hard-link each webview resource to its content-addressed asset.
// Copy these as regular files, just as bundle extraction does without hard-link support.
function releaseAsset(id: string, hash: string) {
  const [cache, revisions, directory, revision, kind, file, ...rest] = id.split(sep);
  if (cache !== "cache" || revisions !== "extension-revisions" || directory !== "revisions" || !revision) return;
  if (kind === "assets" && file === hash && rest.length === 0) return id;
  if (kind === "webviews" && file && rest.length) return join(cache, revisions, directory, revision, "assets", hash);
}

function trackBackupLink(
  linked: Map<string, number>,
  id: string,
  original: string | undefined,
  stat: { dev: number; ino: number; nlink: number },
  hash: string,
) {
  const asset = releaseAsset(id, hash);
  const canonical = asset ?? original ?? id;
  const parts = canonical.split(sep);
  if (!asset && (parts.length !== 4 || parts[0] !== "storage" || parts[1] !== "files"))
    throw Error("Backup contains unsupported hard links");
  const key = JSON.stringify([canonical, stat.dev, stat.ino]);
  // Sorted traversal visits the canonical asset or upload before its aliases.
  const remaining = id === canonical ? stat.nlink : linked.get(key);
  if (!remaining) throw Error("Backup contains unsupported hard links");
  linked.set(key, remaining - 1);
}

async function copyEntry(copy: string, id: string, file: string, hash: string, original?: string) {
  if (original) await link(join(copy, original), join(copy, id));
  else await copyVerified(file, join(copy, id), hash);
}
