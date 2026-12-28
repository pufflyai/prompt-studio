import { createDbInWorker, createSqliteDb, startDeadRowCleanup } from "pst-db";
import type { AppLifecycle } from "./app-contracts";
import { apiLogger } from "./lib/logger";
import { isPgliteCheckpointFailure, pgliteRecoverySteps } from "./lib/pglite-recovery-hint";
import { logStartupPhase } from "./lib/startup-phase";

const pgliteRecoveryHint = (error: unknown, dbPath: string) => {
  const message = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
  if (!isPgliteCheckpointFailure(message)) return null;
  return `PGlite failed to open ${dbPath}. ${pgliteRecoverySteps(dbPath)}.`;
};

const startCleanup = (
  database: Pick<Awaited<ReturnType<typeof createDbInWorker>>, "path" | "pglite" | "cleanupRetiredRows">,
  isQuiet: () => boolean,
) => {
  if (database.path === ":memory:") return async () => {};
  return startDeadRowCleanup(
    database.pglite,
    database.cleanupRetiredRows,
    (err, table) =>
      apiLogger.warn({ err, table, event: "db.dead_row_cleanup.error" }, "Database cleanup failed; it will retry"),
    isQuiet,
  );
};

// Both engines provide one service connection and a drainable cleanup lifecycle.
// PGlite runs in a worker (PS-525). SQLite currently runs on the host thread.
export const openAppDatabase = async (
  path: string,
  lifecycle: AppLifecycle = {},
  storageRoot?: string,
  engine: "sqlite" | "pglite" = "pglite",
  onReleasedUpgrade?: () => void,
) => {
  apiLogger.info({ event: "db.open", engine, thread: engine === "sqlite" ? "main" : "worker" }, "Opening the database");
  try {
    if (engine === "sqlite") {
      const database = createSqliteDb({ path, onLocked: () => lifecycle.onDatabaseLockAcquired?.() });
      return {
        ...database,
        engine,
        startCleanup: (isQuiet: () => boolean) =>
          database.startCleanup(isQuiet, (err) =>
            apiLogger.warn({ err, event: "db.cleanup.error" }, "Database cleanup failed and will retry"),
          ),
      };
    }
    const database = await createDbInWorker({
      path,
      deferCleanup: true,
      storageRoot,
      onLegacyConversionError: ({ owner, error, backupPath }) =>
        apiLogger.error(
          { err: error, owner, backupPath, event: "storage.legacy_conversion.failed" },
          backupPath
            ? "Legacy storage conversion failed; recovery data was saved"
            : "Legacy storage conversion failed; original data was retained",
        ),
      onPhase: (phase) => {
        logStartupPhase(phase);
        if (phase === "database_released_upgrade") onReleasedUpgrade?.();
        if (phase === "database_locked") lifecycle.onDatabaseLockAcquired?.();
      },
      // A worker that dies leaves the database unusable and its lock released, so the runtime must stop:
      // an uncaught error takes the same fatal shutdown path as any other.
      onUnexpectedExit: (error) =>
        setTimeout(() => {
          throw error;
        }),
    });
    return {
      db: database.db,
      path: database.path,
      close: database.close,
      engine,
      startCleanup: (isQuiet: () => boolean) => startCleanup(database, isQuiet),
    };
  } catch (err) {
    if (process.env.PSTDIO_DESKTOP_SIDECAR === "1") process.stdout.write('{"event":"db.open.failed"}\n');
    const hint = engine === "pglite" ? pgliteRecoveryHint(err, path) : null;
    apiLogger.error({ dataDir: path, err, event: "db.open.failed", hint }, hint ?? "Database failed to open");
    if (!hint) throw err;
    throw new Error(hint, { cause: err });
  }
};
