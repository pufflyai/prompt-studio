import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { copyFile, lstat, mkdir, open, readdir, realpath } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { flushDirectory } from "../pglite-home-recovery";

const control = join("pstdio.db", "global", "pg_control");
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
  await verifyControl(root);
}

async function verifyControl(root: string) {
  const path = join(root, control);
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

export async function digest(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

// The source stays read-only. Recheck its complete inventory before publication.
export async function inventory(root: string, copy?: string) {
  const entries = new Map<string, string>();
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
      requireRegularFile(stat);
      const hash = await digest(file);
      entries.set(id, hash);
      if (copy) await copyVerified(file, join(copy, id), hash);
    }
    if (copy) await flushDirectory(join(copy, relative));
  }
  await visit("");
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
  const out = await open(target, "r");
  try {
    if (hash !== (await digest(target))) throw Error("Backup copy mismatch");
    await out.sync();
  } finally {
    await out.close();
  }
}

function requireRegularFile(stat: { isFile: () => boolean; nlink: number }) {
  if (!stat.isFile() || stat.nlink !== 1) throw Error("Backup contains links or special files");
}
