import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeUpgradeHome } from "pst-db/test-fixtures";
import { createApp } from "./app";
import { resolveAppConfig } from "./app-config";
import { productionAppDependencies } from "./app-extension-services";
import { createMemoryConnectionSecretStore } from "./features/extensions/connection-secret-store";
import { convertSqliteHome } from "./services/legacy-import/preferences";
import { folderProjectInput } from "./test-utils/folder-project-input";
import { createLegacyTestApp } from "./test-utils/legacy-app";

const openWith = <T>(
  start: (...args: Parameters<typeof createApp>) => T,
  home: string,
  storage = join(home, "storage"),
) => {
  const config = resolveAppConfig({
    env: { PSTDIO_DB_PATH: join(home, "pstdio.db"), PSTDIO_STORAGE_PATH: storage },
  });
  config.extensions = { buildWebviews: false, release: null };
  return start(
    { config, host: { kind: "standalone", token: "test-local" } },
    {
      ...productionAppDependencies,
      connectionSecretStore: createMemoryConnectionSecretStore(),
    },
  );
};

const open = (home: string, storage?: string) => openWith(createApp, home, storage);

test("the default SQLite API protects its routes, creates a folder project and reopens without PGlite", async () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-app-http-"));
  const previous = process.env.PSTDIO_EXPERIMENTAL_SQLITE;
  const previousHome = process.env.PSTDIO_HOME;
  const headers = { authorization: "Bearer test-local", "content-type": "application/json" };
  try {
    process.env.PSTDIO_HOME = home;
    delete process.env.PSTDIO_EXPERIMENTAL_SQLITE;
    const external = mkdtempSync(join(tmpdir(), "sqlite-external-storage-"));
    try {
      const probe = await open(home, external).then(
        async (app) => {
          await app.close();
          return "unexpected open";
        },
        (error) => error.message,
      );
      expect(probe).toContain("dedicated home");
      expect(existsSync(join(home, "app.db"))).toBe(false);
    } finally {
      rmSync(external, { recursive: true, force: true });
    }
    const first = await open(home);
    const device = first.deps.localDevice.deviceId;
    try {
      await first.extensionsReady;
      await first.startupSettled;
      expect(first.deps.extensionApiMode.storage).toBe("records");
      expect((await first.app.request("/v1/projects/query")).status).toBe(401);
      const project = await first.app.request("/v1/projects", {
        method: "POST",
        headers,
        body: JSON.stringify(folderProjectInput({ name: "SQLite pilot" })),
      });
      expect(project.status).toBe(201);
      expect(await project.json()).toMatchObject({ name: "SQLite pilot" });
      await expect(open(home)).rejects.toThrow("in use");
    } finally {
      await first.close();
    }
    process.env.PSTDIO_EXPERIMENTAL_SQLITE = "0";
    expect(existsSync(join(home, "pstdio.db.lock.sqlite"))).toBe(false);
    const second = await open(home);
    try {
      await second.extensionsReady;
      await second.startupSettled;
      expect(second.deps.localDevice.deviceId).toBe(device);
      const listing = await second.app.request("/v1/projects/query", { headers });
      expect(listing.status).toBe(200);
      expect((await listing.json()).items).toContainEqual(expect.objectContaining({ name: "SQLite pilot" }));
      expect(existsSync(join(home, "pstdio.db"))).toBe(false);
      expect(existsSync(join(home, "app.db"))).toBe(true);
    } finally {
      await second.close();
    }
    writeFileSync(join(home, "pstdio.db"), "unconverted");
    await expect(open(home)).rejects.toThrow("existing PGlite");
    expect(await Bun.file(join(home, "pstdio.db")).text()).toBe("unconverted");
  } finally {
    if (previous === undefined) delete process.env.PSTDIO_EXPERIMENTAL_SQLITE;
    else process.env.PSTDIO_EXPERIMENTAL_SQLITE = previous;
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    await removeUpgradeHome(home);
  }
});

test("SQLite API startup finishes a committed switch but leaves an uncommitted PGlite home untouched", async () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-resume-app-"));
  const previous = process.env.PSTDIO_EXPERIMENTAL_SQLITE;
  const previousHome = process.env.PSTDIO_HOME;
  const path = join(home, "pstdio.db");
  try {
    process.env.PSTDIO_HOME = home;
    delete process.env.PSTDIO_EXPERIMENTAL_SQLITE;
    const legacy = await openWith(createLegacyTestApp, home);
    const deviceId = legacy.deps.localDevice.deviceId;
    let projectId: string;
    try {
      await legacy.extensionsReady;
      await legacy.startupSettled;
      const response = await legacy.app.request("/v1/projects", {
        method: "POST",
        headers: { authorization: "Bearer test-local", "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name: "From PGlite" })),
      });
      expect(response.status).toBe(201);
      projectId = (await response.json()).id;
      expect(projectId).toBeString();
      await legacy.deps.extensionService.recordDefaultSourceChoice(projectId, "sample.removed");
    } finally {
      await legacy.close();
    }
    process.env.PSTDIO_EXPERIMENTAL_SQLITE = "1";
    const logPath = process.env.PSTDIO_LOG_PATH!;
    const upgradeSteps = () =>
      readFileSync(logPath, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .filter((entry) => entry.event === "runtime.startup.phase" && entry.phase.startsWith("database_sqlite_"))
        .map((entry) => entry.phase);
    const previousSteps = upgradeSteps().length;
    await expect(open(home)).rejects.toThrow("existing PGlite");
    expect(upgradeSteps()).toHaveLength(previousSteps);
    expect(existsSync(join(home, "app.db"))).toBe(false);
    await expect(
      convertSqliteHome({ home, deviceId, startedAt: 91, release: "0.53.0", projects: [] }, (phase) => {
        if (phase === "backed-up") throw new Error("interrupted");
      }),
    ).rejects.toThrow("interrupted");
    const steps = ["database_sqlite_backup", "database_sqlite_copy", "database_sqlite_install"];
    expect(upgradeSteps().slice(previousSteps)).toEqual(steps);
    for (let i = 0; i < 2; i++) {
      const app = await open(home);
      try {
        await app.extensionsReady;
        await app.startupSettled;
        expect(app.deps.localDevice.deviceId).toBe(deviceId);
        expect(await app.deps.extensionService.hasDefaultSourceChoice(projectId, "sample.removed")).toBe(true);
        expect(await app.deps.extensionService.hasDefaultSourceChoice(projectId, "sample.new")).toBe(false);
        const response = await app.app.request("/v1/projects/query", {
          headers: { authorization: "Bearer test-local" },
        });
        expect(response.status).toBe(200);
        expect((await response.json()).items).toContainEqual(
          expect.objectContaining({ id: projectId, name: "From PGlite" }),
        );
      } finally {
        await app.close();
      }
      // Only the first restart finishes the switch. Later opens skip conversion.
      expect(upgradeSteps().slice(previousSteps)).toEqual([...steps, "database_sqlite_install"]);
    }
    expect(existsSync(join(home, "backups/sqlite-upgrade-91/pstdio.db/PG_VERSION"))).toBe(true);
    expect(existsSync(path)).toBe(false);
  } finally {
    if (previous === undefined) delete process.env.PSTDIO_EXPERIMENTAL_SQLITE;
    else process.env.PSTDIO_EXPERIMENTAL_SQLITE = previous;
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    await removeUpgradeHome(home);
  }
}, 30000);
