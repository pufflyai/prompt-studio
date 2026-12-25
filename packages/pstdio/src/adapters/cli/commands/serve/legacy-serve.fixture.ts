import { tmpdir } from "node:os";
import { relative } from "node:path";
import { resolveAppConfig } from "pst-api/app";
import { createLegacyTestApp } from "pst-api/test-legacy-app";
import { createServeApp } from "./serve-app";

// Source-only fixture for building authentic old homes before launching the compiled SQLite host.
const root = relative(tmpdir(), process.cwd());
if (
  !/^(pst-packaged-conversion|packaged-db-maintenance|packaged-record-admission|packaged-database-retirement)-[a-zA-Z0-9]{6}$/.test(
    root,
  )
)
  throw new Error("Expected an isolated upgrade fixture");
const serve = createServeApp({
  loadFilesystemAssets: () => new Map(),
  createApp: async (runtime, onDatabaseLockAcquired) => {
    if (!runtime) throw new Error("Expected a test runtime");
    return createLegacyTestApp({
      config: resolveAppConfig({ env: process.env }),
      host: { kind: "runtime", runtime },
      lifecycle: { onDatabaseLockAcquired },
    });
  },
});
await serve({ host: "127.0.0.1", port: 0, ownerType: "persistent" });
