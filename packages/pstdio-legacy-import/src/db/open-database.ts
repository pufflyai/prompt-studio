import { lstatSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DbOpenPhase } from "./connection.pglite";
import type { LegacyConversionFailure } from "./legacy-record-upgrade";
import { canonicalDbPath, resolveDbPath } from "./paths";
import { acquirePgliteLock } from "./pglite-lock";

export interface DbOpenOptions {
  path?: string;
  onPhase?: (phase: DbOpenPhase) => void;
  signal?: AbortSignal;
  /** Folder for encrypted index nodes; defaults to a sibling of the database folder. */
  indexNodesPath?: string;
  storageRoot?: string;
  onLegacyConversionError?: (failure: LegacyConversionFailure) => void;
  /** The runtime vacuums in the background and schedules deletion of retired rows. */
  deferCleanup?: boolean;
}

// Check before creating any legacy lock files and again under ownership. SQLite
// performs the reciprocal check for pstdio.db* after taking its own writer lock.
const requireLegacyHome = (path: string) => {
  if (path === ":memory:") return;
  const home = dirname(path);
  const present = (name: string) => lstatSync(join(home, name), { throwIfNoEntry: false });
  if (
    present(".pstdio-sqlite-home-v1") ||
    present("app.db.writer-lock") ||
    (present("pstdio.db.lock")?.isDirectory() && present("pstdio.db.lock/sqlite-upgrade.json"))
  )
    throw new Error(
      "Cannot open a SQLite home with the legacy database. Select the same SQLite provider to reopen it.",
    );
};

export const createDb = (options?: DbOpenOptions) => open(options);
export const openUpgradeClone = (path: string) => open({ path }, true);

const open = async (options?: DbOpenOptions, sqliteUpgradeClone = false) => {
  const path = canonicalDbPath(resolveDbPath(options?.path));
  requireLegacyHome(path);
  const release = path === ":memory:" ? () => {} : acquirePgliteLock(path);
  try {
    requireLegacyHome(path);
    options?.onPhase?.("database_locked");
    options?.signal?.throwIfAborted();
    const { openLockedDatabase } = await import("./connection.pglite");
    return await openLockedDatabase(path, release, options, sqliteUpgradeClone);
  } catch (error) {
    release();
    throw error;
  }
};
