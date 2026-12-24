import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createMemoryConnectionSecretStore } from "../features/extensions/connection-secret-store";
import { openTestApp, type TestAppOptions } from "./create-test-app";

export type TestHome = {
  root: string;
  home: string;
  mode: ExtensionApiMode;
  databasePath: string;
  storageRoot: string;
  open: (options?: Omit<TestAppOptions, "databasePath" | "storageRoot">) => ReturnType<typeof openTestApp>;
};

const prepareHome = async (mode: ExtensionApiMode) => {
  const sqlite = mode.storage === "records";
  const root = await mkdtemp(join(tmpdir(), "project-installation-"));
  const home = join(root, "home");
  const databasePath = join(home, "pstdio.db");
  const storageRoot = join(home, "storage");
  const previous = {
    PSTDIO_HOME: process.env.PSTDIO_HOME,
    PSTDIO_DEFAULT_EXTENSIONS: process.env.PSTDIO_DEFAULT_EXTENSIONS,
    PSTDIO_EXPERIMENTAL_SQLITE: process.env.PSTDIO_EXPERIMENTAL_SQLITE,
  };
  const dispose = async () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  };
  try {
    await mkdir(home);
    process.env.PSTDIO_HOME = home;
    process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
    process.env.PSTDIO_EXPERIMENTAL_SQLITE = sqlite ? "1" : "0";
    const connectionSecretStore = createMemoryConnectionSecretStore();
    const fixture: TestHome = {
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
    };
    return { fixture, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
};

const modes = [legacyExtensionApi, recordsExtensionApi];
const title = (name: string, mode: ExtensionApiMode) => (mode.storage === "records" ? `SQLite – ${name}` : name);

// Installation tests control when to open, stop and restart each host.
const registerHomes =
  (providers: ExtensionApiMode[]) => (name: string, run: (fixture: TestHome) => Promise<void>, timeout?: number) => {
    for (const mode of providers) {
      test(
        title(name, mode),
        async () => {
          const { fixture, dispose } = await prepareHome(mode);
          try {
            await run(fixture);
          } finally {
            await dispose();
          }
        },
        timeout,
      );
    }
  };

export const testProjectHome = registerHomes(modes);
export const testLegacyProjectHome = registerHomes([legacyExtensionApi]);
export const testSqliteProjectHome = registerHomes([recordsExtensionApi]);

type App = Awaited<ReturnType<TestHome["open"]>>;
type Setup = (
  run: (app: App, root: string, storageRoot: string) => Promise<void> | void,
  options?: () => Parameters<TestHome["open"]>[0],
) => void;

// Some endpoint suites share one running app across related requests. Scope
// their lifecycle hooks to one provider so no handle or home crosses modes.
export const describeProjectApp = (name: string, register: (setup: Setup) => void) => {
  for (const mode of modes) {
    describe(title(name, mode), () => {
      register((run, options) => {
        let fixtureHome: Awaited<ReturnType<typeof prepareHome>> | undefined;
        let handle: App | undefined;
        beforeAll(async () => {
          fixtureHome = await prepareHome(mode);
          const { fixture } = fixtureHome;
          handle = await fixture.open(options?.());
          await handle.startupSettled;
          await run(handle, fixture.root, fixture.storageRoot);
        });
        afterAll(async () => {
          try {
            await handle?.close();
          } finally {
            await fixtureHome?.dispose();
          }
        });
      });
    });
  }
};

// Give each case a fresh host when the fixture mutates installation or file state.
export const testWithProjectFixture =
  <T>(setup: (host: App, root: string, storageRoot: string) => T | Promise<T>) =>
  (name: string, run: (fixture: T) => Promise<void>) =>
    testProjectHome(name, async ({ open, root, storageRoot }) => {
      const host = await open();
      try {
        await host.startupSettled;
        await run(await setup(host, root, storageRoot));
      } finally {
        await host.close();
      }
    });
