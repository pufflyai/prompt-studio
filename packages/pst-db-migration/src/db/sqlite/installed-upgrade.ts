import { Database } from "bun:sqlite";
import { lstatSync } from "node:fs";
import { mkdtemp, open, readdir, readFile, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { flushDirectory, initialize } from "pst-db/migration";
import { assetBytePaths } from "pst-paths";
import { type DbOpenPhase, openLockedDatabase } from "../connection.pglite";
import { engineFile, engineIdentity } from "../pglite-home-recovery";
import { renamePgliteHome as move } from "../rename-pglite-home";
import { digest, verifyCleanControl } from "./backup";
import { exportUnmarked, retiredDirectory } from "./retire-unmarked";
import { copySnapshot } from "./snapshot";
import { verifyReferences } from "./verify-references";

const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false });
function requirePrivateFile(path: string) {
  const entry = stat(path);
  if (!entry?.isFile() || entry.nlink !== 1) throw Error("Missing or unsafe migration file");
}

async function checkLegacy(path: string) {
  const marker = join(path, engineFile);
  const version = join(path, "PG_VERSION");
  requirePrivateFile(version);
  const major = (await readFile(version, "utf8")).trim();
  if (!stat(join(path, "global"))?.isDirectory()) throw Error("Invalid PGlite home");
  requirePrivateFile(join(path, "global", "pg_control"));
  if (!stat(marker)) {
    // The pre-0.46 release used PostgreSQL 17 without an engine marker.
    if (major !== "17") throw Error("Unsupported unmarked database");
    return;
  }
  requirePrivateFile(marker);
  const id = JSON.parse(await readFile(marker, "utf8"));
  if (
    major !== "17" ||
    id.format !== engineIdentity.format ||
    id.engine !== engineIdentity.engine ||
    ![engineIdentity.baseline, "0.46"].includes(id.baseline)
  )
    throw Error("Unrecognized database release");
}

// A power cut can persist PGlite's PID directory entry without its contents.
// Under the home lock, quarantine only a zero-byte artifact from an earlier
// conversion whose original control file still matches a clean shutdown.
async function prepareConversion(path: string, work: string) {
  const pid = join(path, "postmaster.pid");
  const marker = "source-control.sha256";
  const hash = digest(join(path, "global", "pg_control"));
  if (stat(pid)?.size === 0) {
    requirePrivateFile(pid);
    await verifyCleanControl(path);
    const parent = dirname(path);
    for (const name of await readdir(parent)) {
      if (!name.startsWith(`${basename(path)}.converting-`)) continue;
      const prior = join(parent, name);
      const proof = join(prior, marker);
      if (!stat(prior)?.isDirectory() || stat(join(prior, "postmaster.pid"))) continue;
      const entry = stat(proof);
      if (!entry?.isFile() || entry.nlink !== 1 || entry.size !== hash.length) continue;
      if ((await readFile(proof, "utf8")) !== hash) continue;
      await move(pid, join(prior, "postmaster.pid"));
      await flushDirectory(prior);
      await flushDirectory(path);
      break;
    }
    if (stat(pid))
      throw Error("Cannot verify interrupted PGlite conversion. Preserve the home and restore a closed backup.");
  }
  const proof = join(work, marker);
  await Bun.write(proof, hash);
  await syncFile(proof);
  await flushDirectory(work);
  await flushDirectory(dirname(path));
  return proof;
}

type UpgradeOptions = { storageRoot?: string; onPhase?: (phase: DbOpenPhase) => void };
function installedAssets({ storageRoot }: UpgradeOptions) {
  return {
    version: (root: string, owner: { workbenchId: string; extensionId: string }, sha: string) =>
      assetBytePaths(storageRoot ?? root, owner).version(sha),
  };
}
async function convert(path: string, target: string, options: UpgradeOptions) {
  // Use the released admission machinery for older schema journals, files and
  // pending recovery snapshots. The worker keeps the outer lock until SQLite closes.
  const source = await openLockedDatabase(path, () => {}, {
    ...options,
    deferCleanup: true,
    onLegacyConversionError: "abort",
    deferReceiptTransfer: true,
  });
  try {
    const db = new Database(target, { create: true, readwrite: true, strict: true });
    try {
      db.exec("PRAGMA foreign_keys=ON;PRAGMA synchronous=FULL");
      initialize(db);
      await copySnapshot(source.pglite, db);
      await verifyReferences(db, path, installedAssets(options), "upgrade");
    } finally {
      db.close(true);
    }
  } finally {
    await source.close();
  }
}

async function syncFile(file: string) {
  const handle = await open(file, process.platform === "win32" ? "r+" : "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function verifyPendingFiles(candidate: string, path: string, options: UpgradeOptions) {
  const pending = new Database(candidate, { readonly: true });
  try {
    await verifyReferences(pending, path, installedAssets(options));
  } finally {
    pending.close(true);
  }
}

// An interrupted publication must never trigger initialization of an empty database.
// Only a verified pending candidate and its retained source can fill the vacant slot.
function retainedPath(path: string, archive: string, retired: unknown) {
  return retired === undefined ? join(archive, "pglite") : join(retiredDirectory(path, retired), "database");
}
async function recover(path: string, archive: string, candidate: string, options: UpgradeOptions) {
  const parent = dirname(path);

  const receipt = join(archive, "receipt.json");
  for (const suffix of ["-wal", "-shm", "-journal"])
    if (stat(path + suffix)) throw Error("Unexpected SQLite recovery files");
  if (stat(archive)) {
    if (!stat(archive)?.isDirectory()) throw Error("Unsafe database recovery directory");
    requirePrivateFile(receipt);
    const proof = JSON.parse(await readFile(receipt, "utf8"));
    if (proof.format !== 1 || proof.name !== basename(path) || !stat(candidate))
      throw Error("Active SQLite database missing. Preserve recovery files.");
    const retained = retainedPath(path, archive, proof.retired);
    requirePrivateFile(candidate);
    if ((await readdir(archive)).some((n) => !["receipt.json", "candidate", "pglite"].includes(n)))
      throw Error("Unexpected migration recovery files");
    if (!stat(path)) {
      if (!stat(retained)?.isDirectory() || proof.sha256 !== digest(candidate))
        throw Error("Invalid migration recovery files");
      await checkLegacy(retained);
      await verifyPendingFiles(candidate, path, options);
      await move(candidate, path);
      await flushDirectory(parent);
      await flushDirectory(archive);
      return true;
    }
    // A previous attempt stopped before retiring PGlite. It may have been
    // reopened and edited since then. Never promote that stale candidate.
    if (stat(retained) || !stat(path)?.isDirectory()) throw Error("Conflicting database recovery files");
    await move(archive, join(await mkdtemp(path + ".superseded-"), "unpublished"));
  }
  return false;
}
export async function upgradeInstalled(path: string, options: UpgradeOptions) {
  const parent = dirname(path);
  const archive = path + ".before-sqlite";
  let retired: string | undefined;
  const candidate = join(archive, "candidate");
  if (await recover(path, archive, candidate, options)) return;
  await checkLegacy(path);
  const work = await mkdtemp(path + ".converting-");
  try {
    const file = join(work, "candidate");
    if (!stat(join(path, engineFile))) {
      options.onPhase?.("database_retiring");
      retired = await exportUnmarked(path, file);
    } else {
      const proof = await prepareConversion(path, work);
      await convert(path, file, options);
      await rm(proof);
    }
    await syncFile(file);
    const record = join(work, "receipt.json");
    await Bun.write(record, JSON.stringify({ format: 1, name: basename(path), retired, sha256: digest(file) }));
    await syncFile(record);
    await flushDirectory(work);
    await move(work, archive);
  } catch (error) {
    await rm(work, { recursive: true, force: true });
    throw error;
  }
  await flushDirectory(parent);
  const retained = retainedPath(path, archive, retired);
  await move(path, retained);
  await flushDirectory(dirname(retained));
  if (retired) options.onPhase?.("database_retired");
  await flushDirectory(parent);
  await move(candidate, path);
  await flushDirectory(parent);
  await flushDirectory(archive);
}
