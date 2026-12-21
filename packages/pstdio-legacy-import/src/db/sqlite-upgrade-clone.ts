import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { copyFile, lstat, mkdir, open, readdir, readFile, realpath, rename, rm, statfs } from "node:fs/promises";
import { dirname, join } from "node:path";
import { flushDirectory, hasCurrentIdentity } from "./pglite-home-recovery";
import { acquirePgliteLock } from "./pglite-lock";
import { hasUpgradeSnapshots } from "./upgrade-snapshot";

type Upgrade = { home: string; startedAt: number; release: string };
type Clone = { work: string; path: string; backup: string };
const database = "pstdio.db";
// The released engine stores index nodes and recovery payloads outside the PostgreSQL directory.
export const roots = [database, `${database}-documents`, `${database}-index-nodes`, `${database}-recovery`];
export const info = (file: string) =>
  lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });

export const requireCloneCapacity = (available: number, bytes: number) => {
  const required = Math.ceil(bytes * 1.2);
  if (available < required)
    throw new Error(
      `SQLite upgrade needs ${required} free bytes (1.2 times database size), only ${available} available`,
    );
};

export const inventory = async (root: string, names: string[], requireDatabase = true) => {
  const folders: string[] = [];
  const files: { path: string; bytes: number }[] = [];
  const visit = async (path: string, folder = false) => {
    const entry = await lstat(join(root, path));
    if (entry.isDirectory()) {
      folders.push(path);
      for (const name of (await readdir(join(root, path))).sort()) await visit(`${path}/${name}`);
    } else if (!folder && entry.isFile() && entry.nlink === 1) {
      files.push({ path, bytes: entry.size });
    } else throw new Error(`Unexpected link or file type in SQLite upgrade input: ${path}`);
  };
  for (const name of names) await visit(name, roots.includes(name));
  if (requireDatabase && !files.some((file) => file.path === "pstdio.db/PG_VERSION"))
    throw new Error("Missing legacy database for SQLite upgrade");
  return { folders, files };
};

export const sha256 = async (path: string) => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
};

export const durable = async (path: string, value: string) => {
  const file = await open(path, "wx", 0o600);
  try {
    await file.writeFile(value);
    await file.sync();
  } finally {
    await file.close();
  }
};

const cloneFiles = async (home: string, work: string, tree: Awaited<ReturnType<typeof inventory>>) => {
  await mkdir(work, { mode: 0o700 });
  for (const folder of tree.folders) await mkdir(join(work, folder), { mode: 0o700 });
  for (const { path } of tree.files) {
    const target = join(work, path);
    await copyFile(join(home, path), target, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
    const file = await open(target, "r");
    try {
      await file.sync();
    } finally {
      await file.close();
    }
  }
  for (const folder of [...tree.folders].reverse()) await flushDirectory(join(work, folder));
  await flushDirectory(work);
};

export const manifest = async (
  root: string,
  source: string,
  release: string,
  tree: Awaited<ReturnType<typeof inventory>>,
) => {
  const files = [];
  for (const entry of tree.files) files.push({ ...entry, sha256: await sha256(join(root, entry.path)) });
  const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
  return JSON.stringify({ source, release, bytes, folders: tree.folders, files });
};

const prepare = async (home: string, backup: string, release: string) => {
  const names = await readdir(home);
  const tree = await inventory(
    home,
    roots.filter((name) => names.includes(name)),
  );
  if (!(await hasCurrentIdentity(join(home, database))))
    throw new Error("Unsupported legacy database for SQLite upgrade");
  const work = join(backup, "work");
  const existing = await info(backup);
  if (existing) {
    if (!existing.isDirectory() || !(await lstat(work)).isDirectory()) throw new Error("Invalid SQLite upgrade backup");
    const saved = await readFile(join(backup, "backup.json"), "utf8");
    const done = await readFile(join(backup, "done"), "utf8");
    if (
      done !== createHash("sha256").update(saved).digest("hex") ||
      saved !== (await manifest(home, home, release, tree))
    )
      throw new Error("SQLite upgrade source or backup changed. Start a new upgrade.");
    // The engine mutates the clone. Never overwrite that progress or follow links on reopen.
    const entries = await readdir(work);
    if (entries.includes("backups")) throw new Error("Unresolved legacy recovery exports. Start a new upgrade.");
    await inventory(work, entries.sort());
    if (!(await hasCurrentIdentity(join(work, database)))) throw new Error("Unsupported SQLite upgrade clone");
    return;
  }
  const staging = `${backup}.partial`;
  const partial = await info(staging);
  if (partial) {
    if (!partial.isDirectory()) throw new Error("Invalid SQLite upgrade staging directory");
    const names = await readdir(staging);
    if (names.some((name) => !["work", "backup.json", "done"].includes(name)))
      throw new Error("Unexpected files in SQLite upgrade staging directory");
    await rm(staging, { recursive: true });
  }
  const disk = await statfs(dirname(backup));
  requireCloneCapacity(
    disk.bavail * disk.bsize,
    tree.files.reduce((sum, file) => sum + file.bytes, 0),
  );
  await mkdir(staging, { mode: 0o700 });
  const target = join(staging, "work");
  await cloneFiles(home, target, tree);
  const saved = await manifest(home, home, release, tree);
  if (saved !== (await manifest(target, home, release, tree)))
    throw new Error("SQLite upgrade copy verification failed");
  await durable(join(staging, "backup.json"), saved);
  await durable(join(staging, "done"), createHash("sha256").update(saved).digest("hex"));
  await flushDirectory(staging);
  await rename(staging, backup);
  await flushDirectory(dirname(backup));
};

// The upgrade coordinator must reuse the same start time on resume. The original stays locked
// for the entire import, including verification. Only the clone path is for opening in PGlite.
export const withSqliteUpgradeClone = async <T>(input: Upgrade, use: (clone: Clone) => Promise<T>) => {
  if (!Number.isSafeInteger(input.startedAt) || input.startedAt < 0) throw new Error("Invalid upgrade start time");
  const home = await realpath(input.home);
  const path = join(home, database);
  const release = acquirePgliteLock(path);
  try {
    if (await hasUpgradeSnapshots(path))
      throw new Error("Complete the previous legacy upgrade before converting to SQLite");
    const backups = join(home, "backups");
    await mkdir(backups, { recursive: true, mode: 0o700 });
    if (!(await lstat(backups)).isDirectory()) throw new Error("Invalid SQLite upgrade backups directory");
    await flushDirectory(home);
    const backup = join(backups, `sqlite-upgrade-${input.startedAt}`);
    await prepare(home, backup, input.release);
    const work = join(backup, "work");
    return await use({ work, path: join(work, database), backup });
  } finally {
    release();
  }
};
