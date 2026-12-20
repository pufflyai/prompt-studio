import { test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryConnectionSecretStore } from "../features/extensions/connection-secret-store";
import { createTestApp, openTestApp, type TestAppOptions } from "./create-test-app";

type Open = (options?: Omit<TestAppOptions, "databasePath" | "storageRoot">) => ReturnType<typeof openTestApp>;

// Keep each SQLite case in a real disposable home so it exercises the same
// startup guard, migrations and writer lock as the packaged app.
export const testWithApp = (name: string, run: (open: Open) => Promise<void>) => {
  test(name, () => run(createTestApp));
  test(`SQLite – ${name}`, async () => {
    const home = mkdtempSync(join(tmpdir(), "pst-test-sqlite-"));
    const previous = process.env.PSTDIO_HOME;
    const flag = process.env.PSTDIO_EXPERIMENTAL_SQLITE;
    try {
      process.env.PSTDIO_HOME = home;
      process.env.PSTDIO_EXPERIMENTAL_SQLITE = "1";
      await run((options) =>
        openTestApp({
          connectionSecretStore: createMemoryConnectionSecretStore(),
          ...options,
          databasePath: join(home, "pstdio.db"),
          storageRoot: join(home, "storage"),
        }),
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
