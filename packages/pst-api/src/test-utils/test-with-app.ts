import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryConnectionSecretStore } from "../features/extensions/connection-secret-store";
import { createTestApp, openTestApp, type TestAppOptions } from "./create-test-app";

export type OpenTestApp = (
  options?: Omit<TestAppOptions, "databasePath" | "storageRoot">,
) => ReturnType<typeof openTestApp>;

// Keep each SQLite case in a real disposable home so it exercises the same
// startup guard, migrations and writer lock as the packaged app.
export const testWithApp = (name: string, run: (open: OpenTestApp) => Promise<void>) => {
  // These are steady-state endpoint cases. Let initialization finish even
  // when a short request would otherwise close the runtime during startup.
  const ready =
    (open: OpenTestApp, storage: "legacy" | "records"): OpenTestApp =>
    async (options) => {
      const app = await open(options);
      try {
        expect(app.deps.extensionApiMode.storage).toBe(storage);
        await app.extensionsReady;
        return app;
      } catch (error) {
        await app.close();
        throw error;
      }
    };
  test(name, () => run(ready(createTestApp, "legacy")));
  test(`SQLite – ${name}`, async () => {
    const home = mkdtempSync(join(tmpdir(), "pst-test-sqlite-"));
    const previous = process.env.PSTDIO_HOME;
    const flag = process.env.PSTDIO_EXPERIMENTAL_SQLITE;
    try {
      process.env.PSTDIO_HOME = home;
      process.env.PSTDIO_EXPERIMENTAL_SQLITE = "1";
      await run(
        ready(
          (options) =>
            openTestApp({
              connectionSecretStore: createMemoryConnectionSecretStore(),
              ...options,
              databasePath: join(home, "pstdio.db"),
              storageRoot: join(home, "storage"),
            }),
          "records",
        ),
      );
    } finally {
      if (previous === undefined) delete process.env.PSTDIO_HOME;
      else process.env.PSTDIO_HOME = previous;
      if (flag === undefined) delete process.env.PSTDIO_EXPERIMENTAL_SQLITE;
      else process.env.PSTDIO_EXPERIMENTAL_SQLITE = flag;
      rmSync(home, { recursive: true, force: true });
    }
  });
};

// Give each endpoint case its own ready runtime and close it even on a failed assertion.
export type EndpointApp = Awaited<ReturnType<OpenTestApp>>;
export const testEndpoint = (
  name: string,
  run: (handle: EndpointApp) => Promise<void>,
  options?: () => Parameters<OpenTestApp>[0],
) =>
  testWithApp(name, async (open) => {
    const handle = await open(options?.());
    try {
      await run(handle);
    } finally {
      await handle.close();
    }
  });
