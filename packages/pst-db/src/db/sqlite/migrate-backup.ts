import { Database } from "bun:sqlite";
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rename } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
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

async function upgrade(source: string, destination: string, ready: string, storage: HomeStorage) {
  const legacy = await openPglite(source, pgliteIdentity);
  try {
    await legacy.waitReady;
    const target = new Database(destination, { create: true, readwrite: true, strict: true });
    try {
      target.exec("PRAGMA foreign_keys=ON");
      initialize(target);
      await copySnapshot(legacy, target);
      await verifyReferences(target, destination, storage, "upgrade");
      return await relocateHomeFiles(target, dirname(destination), ready, storage);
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
    if (direction === "upgrade") await prepareLegacy(file, stage, storage);
    await rename(file, previous);
    for (const suffix of ["-wal", "-shm"])
      if (original.has(`pstdio.db${suffix}`)) await rename(file + suffix, previous + suffix);
    const releases =
      direction === "upgrade"
        ? await upgrade(previous, file, ready, storage)
        : await rollback(previous, file, ready, storage);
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

async function prepareLegacy(file: string, stage: string, storage: HomeStorage) {
  if (await hasUpgradeSnapshots(file))
    throw Error("Resume pending upgrade snapshots with the previous release before conversion");
  const identity = JSON.parse(await readFile(join(file, engineFile), "utf8"));
  if (!isDeepStrictEqual(identity, engineIdentity)) {
    if (!isDeepStrictEqual(identity, { ...engineIdentity, baseline: "0.46" }))
      throw Error("Unsupported PGlite release");
    // Use the previous release's schema and sync admission on the clone only.
    const previous = await openPglite(file, pgliteIdentity);
    try {
      await previous.waitReady;
      await prepareUploadPaths(previous, stage, storage);
    } finally {
      await previous.close();
    }
    const released = await openLegacy({
      path: file,
      deferCleanup: true,
      storageRoot: join(stage, "storage"),
      onLegacyConversionError: "abort",
      deferReceiptTransfer: true,
    });
    await released.close();
  }
}

async function checkExternalFiles(stage: string, original: Map<string, string>) {
  const staged = await inventory(stage);
  for (const [name, hash] of original) {
    if (["pstdio.db", "pstdio.db-wal", "pstdio.db-shm"].includes(name) || name.startsWith(`pstdio.db${sep}`)) continue;
    if (staged.get(name) !== hash) throw Error("An external file changed during migration");
  }
}
