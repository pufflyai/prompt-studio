import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createMemoryConnectionSecretStore } from "../features/extensions/connection-secret-store";
import { openTestApp, type TestAppOptions } from "./create-test-app";

type TestHome = {
  root: string;
  home: string;
  mode: ExtensionApiMode;
  databasePath: string;
  storageRoot: string;
  open: (options?: Omit<TestAppOptions, "databasePath" | "storageRoot">) => ReturnType<typeof openTestApp>;
};

// Installation tests need to set defaults before startup and reopen the same
// home. The fixture owns the home, while the test controls when to stop each host.
const registerHomes =
  (modes: ExtensionApiMode[]) => (name: string, run: (fixture: TestHome) => Promise<void>, timeout?: number) => {
    for (const mode of modes) {
      const sqlite = mode.storage === "records";
      test(
        sqlite ? `SQLite – ${name}` : name,
        async () => {
          const root = await mkdtemp(join(tmpdir(), "project-installation-"));
          const home = join(root, "home");
          const databasePath = join(home, "pstdio.db");
          const storageRoot = join(home, "storage");
          const previous = {
            PSTDIO_HOME: process.env.PSTDIO_HOME,
            PSTDIO_DEFAULT_EXTENSIONS: process.env.PSTDIO_DEFAULT_EXTENSIONS,
            PSTDIO_EXPERIMENTAL_SQLITE: process.env.PSTDIO_EXPERIMENTAL_SQLITE,
          };
          try {
            await mkdir(home);
            process.env.PSTDIO_HOME = home;
            process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
            process.env.PSTDIO_EXPERIMENTAL_SQLITE = sqlite ? "1" : "0";
            const connectionSecretStore = createMemoryConnectionSecretStore();
            await run({
              root,
              home,
              mode,
              databasePath,
              storageRoot,
              open: async (options) => {
                const handle = await openTestApp({ databasePath, storageRoot, connectionSecretStore, ...options });
                try {
                  expect(handle.deps.extensionApiMode.storage).toBe(mode.storage);
                  return handle;
                } catch (error) {
                  await handle.close();
                  throw error;
                }
              },
            });
          } finally {
            for (const [key, value] of Object.entries(previous)) {
              if (value === undefined) delete process.env[key];
              else process.env[key] = value;
            }
            await rm(root, { recursive: true, force: true });
          }
        },
        timeout,
      );
    }
  };

export const testProjectHome = registerHomes([legacyExtensionApi, recordsExtensionApi]);
export const testSqliteProjectHome = registerHomes([recordsExtensionApi]);
