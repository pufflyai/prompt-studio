import { Database } from "bun:sqlite";
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rename } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { hasReleasedJournal, verifyReleasedJournal } from "../baseline-0-49";
import { withMigrationsFolder } from "../migration-assets";
import { createDb as openLegacy } from "../open-database";
import { openPglite } from "../open-pglite";
import { engineFile, engineIdentity, flushDirectory } from "../pglite-home-recovery";
import { pgliteIdentity } from "../pglite-identity";
import { hasUpgradeSnapshots } from "../upgrade-snapshot";
import { assertClosed, inventory, lockBackup } from "./backup";
import { openFile } from "./open";
import { restoreLegacy } from "./restore-legacy";
import { initialize } from "./schema";
import { copySnapshot } from "./snapshot";
import {
  type HomeStorage,
  type InstalledRelease,
  prepareUploadPaths,
  relocateHomeFiles,
  verifyReferences,
} from "./verify-references";

async function upgrade(file: string, candidate: string, ready: string, storage: HomeStorage) {
  const stage = dirname(file);
  const legacy = await openBackupSource(file, stage, storage);
  try {
    const target = new Database(candidate, { create: true, readwrite: true, strict: true });
    try {
      target.exec("PRAGMA foreign_keys=ON");
      initialize(target);
      await copySnapshot(legacy.pglite, target);
      await verifyReferences(target, file, storage, "upgrade");
      return await relocateHomeFiles(target, stage, ready, storage);
    } finally {
      target.close(true);
    }
  } finally {
    await legacy.close();
  }
}

async function rollback(source: string, destination: string, ready: string, storage: HomeStorage) {
  const { sqlite, dispose } = openFile({ path: source });
  try {
    if (
      sqlite.query("PRAGMA foreign_key_check").get() ||
      !isDeepStrictEqual(sqlite.query("PRAGMA integrity_check").values(), [["ok"]])
    )
      throw Error("Invalid SQLite backup");
    await verifyReferences(sqlite, destination, storage);
    const releases = await relocateHomeFiles(sqlite, dirname(destination), ready, storage);
    const legacy = await openLegacy({ path: destination, deferCleanup: true });
    try {
      await restoreLegacy(sqlite, legacy.pglite);
      return releases;
    } finally {
      await legacy.close();
    }
  } finally {
    dispose();
  }
}

// The output directory is exclusively reserved. A killed attempt leaves only
// private staging data. Only a verified, closed home is published as "ready".
export async function migrateBackup(
  direction: "upgrade" | "rollback",
  input: string,
  output: string,
  storage: HomeStorage & {
    relocateRelease(stage: string, ready: string, source: InstalledRelease, destination: string): Promise<void>;
  },
) {
  // System temporary directories may be aliases (e.g. /var on macOS).
  // Canonicalize ancestors but reject a linked backup itself.
  const source = resolve(input);
  if (!(await lstat(source)).isDirectory()) throw Error("Backup must be a physical directory");
  const backup = await realpath(source);
  const requested = resolve(output);
  const parent = await realpath(dirname(requested));
  const destination = join(parent, basename(requested));
  const rel = relative(backup, destination);
  if (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`))
    throw Error("Use a separate physical output directory");
  await assertClosed(backup, direction);
  const release = await lockBackup(backup);
  try {
    await mkdir(destination, { mode: 0o700 });
    const ready = join(destination, "ready");
    const stage = join(destination, "staging");
    await mkdir(stage, { mode: 0o700 });
    const original = await inventory(backup, stage);
    await assertClosed(stage, direction);
    const file = join(stage, "pstdio.db");
    const previous = join(destination, "input.db");
    let releases: Awaited<ReturnType<typeof upgrade>>;
    if (direction === "upgrade") {
      // Keep the staged database beside its own files through admission. Neither
      // database can be renamed while its engine is open.
      const candidate = join(destination, "candidate.db");
      releases = await upgrade(file, candidate, ready, storage);
      await rename(file, previous);
      await rename(candidate, file);
    } else {
      await rename(file, previous);
      for (const suffix of ["-wal", "-shm"])
        if (original.has(`pstdio.db${suffix}`)) await rename(file + suffix, previous + suffix);
      releases = await rollback(previous, file, ready, storage);
    }
    const check = await inventory(backup);
    if (!isDeepStrictEqual(original, check)) throw Error("Backup changed during migration");
    // Verify the exact copy before rebinding path-dependent release metadata on the clone.
    await checkExternalFiles(stage, original);
    for (const { source, destination } of releases) await storage.relocateRelease(stage, ready, source, destination);
    // The returned PGlite home may be upgraded again. Preserve the previous
    // switch receipt and database outside the next switch's reserved slot.
    if (direction === "rollback" && original.has(`pstdio.db.before-sqlite${sep}`)) {
      const backups = join(stage, "backups");
      await mkdir(backups, { recursive: true, mode: 0o700 });
      const saved = await mkdtemp(join(backups, "pre-rollback-"));
      await rename(file + ".before-sqlite", join(saved, "pstdio.db.before-sqlite"));
      await flushDirectory(saved);
      await flushDirectory(backups);
    }
    await assertClosed(stage, direction === "upgrade" ? "rollback" : "upgrade");
    if ((await lstat(file)).isFile()) {
      const handle = await open(file, process.platform === "win32" ? "r+" : "r");
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
    await flushDirectory(stage);

    await rename(stage, ready);
    await flushDirectory(destination);
    await flushDirectory(parent);
    return ready;
  } finally {
    release();
  }
}

async function openBackupSource(file: string, stage: string, storage: HomeStorage) {
  if (await hasUpgradeSnapshots(file))
    throw Error("Resume pending upgrade snapshots with the previous release before conversion");
  const identity = JSON.parse(await readFile(join(file, engineFile), "utf8"));
  const released = isDeepStrictEqual(identity, { ...engineIdentity, baseline: "0.46" });
  if (!released && !isDeepStrictEqual(identity, engineIdentity)) throw Error("Unsupported PGlite release");

  // A baseline marker spans multiple migrations. Only a complete, verified
  // journal can bypass admission. An interrupted baseline switch can still
  // have the released journal after its marker was replaced.
  const previous = await openPglite(file, pgliteIdentity);
  let keepOpen = false;
  try {
    await previous.waitReady;
    const releasedJournal = await hasReleasedJournal(previous);
    if (released && !releasedJournal) throw Error("Unexpected PGlite migration history");
    let complete = false;
    await withMigrationsFolder(async (folder) => {
      const { applied, journal } = await verifyReleasedJournal(previous, folder);
      complete = applied === journal.length;
    }, releasedJournal);
    if (!releasedJournal && complete) {
      keepOpen = true;
      return { pglite: previous, close: () => previous.close() };
    }
    await prepareUploadPaths(previous, stage, storage);
  } finally {
    if (!keepOpen) await previous.close();
  }
  return openLegacy({
    path: file,
    deferCleanup: true,
    storageRoot: join(stage, "storage"),
    onLegacyConversionError: "abort",
    deferReceiptTransfer: true,
  });
}

async function checkExternalFiles(stage: string, original: Map<string, string>) {
  const staged = await inventory(stage);
  for (const [name, hash] of original) {
    if (["pstdio.db", "pstdio.db-wal", "pstdio.db-shm"].includes(name) || name.startsWith(`pstdio.db${sep}`)) continue;
    if (staged.get(name) !== hash) throw Error("An external file changed during migration");
  }
}
