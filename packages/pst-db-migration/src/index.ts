import { openSqliteWorker } from "pst-db";

declare const PSTDIO_BUILD_DATABASE_WORKER: string | undefined;

// Only the installed application opts into conversion. The database package
// opens SQLite directly and cannot load a historical engine.
export function openInstalledDatabase(options: Omit<Parameters<typeof openSqliteWorker>[0], "workerUrl">) {
  const workerUrl =
    typeof PSTDIO_BUILD_DATABASE_WORKER === "string"
      ? PSTDIO_BUILD_DATABASE_WORKER
      : new URL("./worker.ts", import.meta.url).href;
  return openSqliteWorker({ ...options, workerUrl });
}
