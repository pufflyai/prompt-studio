import { lstatSync } from "node:fs";
import { serveDatabaseWorker } from "pst-db/worker";

// The SQLite worker holds the same home lock during preparation and normal use.
serveDatabaseWorker(async (path, options) => {
  if (
    !lstatSync(path, { throwIfNoEntry: false }) &&
    lstatSync(path + ".reimport-0.49", { throwIfNoEntry: false })?.isDirectory()
  ) {
    const { recoverBatchHome } = await import("./db/batch-reimport-home");
    await recoverBatchHome(path);
  }
  const current = lstatSync(path, { throwIfNoEntry: false });
  if (current?.isDirectory() || (!current && lstatSync(path + ".before-sqlite", { throwIfNoEntry: false }))) {
    const { upgradeInstalled } = await import("./db/sqlite/installed-upgrade");
    await upgradeInstalled(path, { storageRoot: options.storageRoot, onPhase: options.onPhase });
  }
});
