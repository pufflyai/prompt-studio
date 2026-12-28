import { createHash } from "node:crypto";
import { createReadStream, type Stats } from "node:fs";
import {
  constants,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  statfs,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, posix, relative, sep } from "node:path";
import { engineFile, flushDirectory } from "../../db/pglite-home-recovery";
import { acquirePgliteLock } from "../../db/pglite-lock";

const database = "pstdio.db";
const locks = new Set([`${database}.lock`, `${database}.lock.sqlite`, `${database}.lock.sqlite-journal`]);
interface Options {
  available?: () => number;
  beforePublish?: () => void;
}

async function ensureClosedCopyRoot(root: string) {
  const marker = join(root, database, engineFile);
  const folder = await lstat(join(root, database)).catch(() => undefined);
  if (!folder?.isDirectory() || !(await lstat(marker).catch(() => undefined))?.isFile())
    throw Error("Incomplete Prompt Studio home");
  const identity = JSON.parse(await readFile(marker, "utf8"));
  if (identity.format !== 1 || identity.engine !== "pglite-0.4" || !["0.46", "0.49"].includes(identity.baseline))
    throw Error("Unsupported PGlite home");
  for (const name of ["PG_VERSION", "global/pg_control"]) {
    const file = join(root, database, name);
    if (!(await lstat(file).catch(() => undefined))?.isFile()) throw Error("Incomplete Prompt Studio home");
  }
}

async function separate(source: string, target: string) {
  const root = await realpath(source);
  const dir = await realpath(dirname(target));
  const path = join(dir, basename(target));
  const nested = relative(root, path);
  if (!nested || (!isAbsolute(nested) && nested !== ".." && !nested.startsWith(`..${sep}`)))
    throw Error("Choose a separate destination");
  try {
    await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { root, path, dir };
    throw error;
  }
  throw Error("Destination exists");
}

async function syncFile(file: string) {
  const handle = await open(file, "r+");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function inspect(root: string, options: { copyTo?: string; measure?: boolean } = {}) {
  const hash = createHash("sha256");
  let files = 0,
    bytes = 0;
  const visitFile = async (path: string, key: string, stat: Stats, dest?: string) => {
    if (!stat.isFile()) throw Error("Home contains a link or unsupported file");
    files++;
    bytes += stat.size;
    if (options.measure) return;
    hash.update(JSON.stringify(["file", key, stat.size]));
    for await (const part of createReadStream(path)) hash.update(part);
    if (dest) {
      await copyFile(path, dest, constants.COPYFILE_EXCL);
      await syncFile(dest);
    }
  };
  const visit = async (folder: string) => {
    for (const name of (await readdir(join(root, folder))).sort()) {
      if (!folder && locks.has(name)) continue;
      const key = posix.join(folder, name);
      const path = join(root, key);
      const stat = await lstat(path);
      const dest = options.copyTo && join(options.copyTo, key);
      if (stat.isDirectory()) {
        hash.update(JSON.stringify(["dir", key]));
        if (dest) await mkdir(dest, { mode: 0o700 });
        await visit(key);
        if (dest) await flushDirectory(dest);
        continue;
      }
      await visitFile(path, key, stat, dest);
    }
  };
  await visit("");
  if (options.copyTo) await flushDirectory(options.copyTo);
  return { files, bytes, digest: hash.digest("hex") };
}
type Inventory = Awaited<ReturnType<typeof inspect>>;
function compare(a: Inventory, b: Inventory) {
  if (a.digest !== b.digest || a.files !== b.files || a.bytes !== b.bytes) throw Error("Home backup mismatch");
}

async function checkSpace(root: string, dir: string, available?: () => number) {
  const size = await inspect(root, { measure: true });
  const stat = await statfs(dir);
  const free = available?.() ?? stat.bavail * stat.bsize;
  if (free < size.bytes + size.files * stat.bsize) throw Error("Insufficient space for backup");
}

async function publishReceipt(folder: string, summary: Inventory) {
  const file = await open(join(folder, "inventory.json"), "wx", 0o600);
  try {
    await file.writeFile(JSON.stringify(summary));
    await file.sync();
  } finally {
    await file.close();
  }
  await flushDirectory(folder);
}

// Opening a legacy lock can create a permanent format fence. Only take an
// existing, clean lease. A stale sidecar would require SQLite recovery.
async function requireFence(root: string) {
  const name = join(root, `${database}.lock`);
  if (
    !(await lstat(name).catch(() => undefined))?.isDirectory() ||
    !(await lstat(join(name, "sqlite-format.active")).catch(() => undefined))?.isDirectory() ||
    !(await lstat(`${name}.sqlite`).catch(() => undefined))?.isFile()
  )
    throw Error("Missing existing database fence");
  for (const suffix of ["-journal", "-wal", "-shm"]) {
    try {
      await lstat(`${name}.sqlite${suffix}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    throw Error("Database in use or unclean fence");
  }
}

async function stageBackup<T>(dir: string, write: (staged: string) => Promise<T>) {
  const staged = await mkdtemp(join(dir, ".backup-"));
  const created = await lstat(staged);
  try {
    return await write(staged);
  } finally {
    const current = await lstat(staged);
    if (current.isDirectory() && current.dev === created.dev && current.ino === created.ino)
      await rm(staged, { recursive: true });
  }
}

// Call only after closing the synthetic source or obtaining a complete offline
// backup. The lock prevents a cooperating runtime from restarting during copy.
export async function copyClosedHome(source: string, target: string, options: Options = {}) {
  const { root, dir, path } = await separate(source, target);
  await ensureClosedCopyRoot(root);
  await requireFence(root);
  const unlock = acquirePgliteLock(join(root, database));
  try {
    await checkSpace(root, dir, options.available);
    return await stageBackup(dir, async (staged) => {
      const home = join(staged, "home");
      await mkdir(home, { mode: 0o700 });
      const original = await inspect(root, { copyTo: home });
      compare(original, await inspect(home));
      compare(original, await inspect(root));
      await publishReceipt(staged, original);
      options.beforePublish?.();
      await mkdir(path, { mode: 0o700 });
      await rename(home, join(path, "home"));
      await rename(join(staged, "inventory.json"), join(path, "inventory.json"));
      await flushDirectory(path);
      await flushDirectory(dir);
      return original;
    });
  } finally {
    unlock();
  }
}

export async function verifyBackup(folder: string) {
  const home = join(folder, "home");
  if (!(await lstat(home)).isDirectory()) throw Error("Incomplete backup");
  const expected = JSON.parse(await readFile(join(folder, "inventory.json"), "utf8")) as Inventory;
  await ensureClosedCopyRoot(home);
  const actual = await inspect(home);
  compare(expected, actual);
  return actual;
}

// Restore to a new offline directory. The old home is never renamed or deleted.
export async function restoreBackup(folder: string, destination: string) {
  const { root, dir, path } = await separate(folder, destination);
  const expected = await verifyBackup(root);
  const home = join(root, "home");
  await checkSpace(home, dir);
  await mkdir(path, { mode: 0o700 });
  compare(expected, await inspect(home, { copyTo: path }));
  compare(expected, await inspect(path));
  await flushDirectory(dir);
}
