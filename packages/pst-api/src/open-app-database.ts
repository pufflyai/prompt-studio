import { openSqliteWorker } from "pst-db";
import type { AppLifecycle } from "./app-contracts";
import { apiLogger } from "./lib/logger";
import { logStartupPhase } from "./lib/startup-phase";

export const openAppDatabase = async (path: string, lifecycle: AppLifecycle = {}, storageRoot?: string) => {
  apiLogger.info({ event: "db.open", engine: "sqlite", thread: "worker" }, "Opening the database");
  try {
    const database = await openSqliteWorker({
      path,
      storageRoot,
      onPhase(phase) {
        if (phase !== "database_opened") logStartupPhase(phase);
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
    logStartupPhase("database_opened");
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
