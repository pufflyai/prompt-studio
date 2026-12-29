import { openInstalledDatabase } from "pst-db-migration";
import type { AppLifecycle } from "./app-contracts";
import { apiLogger } from "./lib/logger";
import { logStartupPhase } from "./lib/startup-phase";

export const openAppDatabase = async (path: string, lifecycle: AppLifecycle = {}, storageRoot?: string) => {
  apiLogger.info({ event: "db.open", engine: "sqlite", thread: "worker" }, "Opening the database");
  try {
    let opened = false;
    const database = await openInstalledDatabase({
      path,
      storageRoot,
      onPhase(phase) {
        // The legacy reader finishes its own migrations before the SQLite copy begins.
        if (phase === "database_migrated") return;
        if (phase === "database_opened") opened = true;
        logStartupPhase(phase);
      },
      onLocked() {
        logStartupPhase("database_locked");
        lifecycle.onDatabaseLockAcquired?.();
      },
      onUnexpectedExit(error) {
        // The lock died with its owner. Stop serving rather than retrying a possible write.
        setTimeout(() => {
          throw error;
        });
      },
    });
    if (!opened) logStartupPhase("database_opened");
    logStartupPhase("database_migrated");
    return {
      ...database,
      startCleanup: (isQuiet: () => boolean) =>
        database.startCleanup(isQuiet, (err) =>
          apiLogger.warn({ err, event: "db.cleanup.error" }, "Database cleanup failed and will retry"),
        ),
    };
  } catch (err) {
    if (process.env.PSTDIO_DESKTOP_SIDECAR === "1") process.stdout.write('{"event":"db.open.failed"}\n');
    apiLogger.error({ dataDir: path, err, event: "db.open.failed" }, "Database failed to open");
    throw err;
  }
};
