import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import { resolveAppConfig } from "./app-config";
import { productionAppDependencies } from "./app-extension-services";
import { createMemoryConnectionSecretStore } from "./features/extensions/connection-secret-store";
import { folderProjectInput } from "./test-utils/folder-project-input";

const open = (home: string, storage = join(home, "storage")) => {
  const config = resolveAppConfig({
    env: { PSTDIO_DB_PATH: join(home, "pstdio.db"), PSTDIO_STORAGE_PATH: storage },
  });
  config.extensions = { buildWebviews: false, release: null };
  return createApp(
    { config, host: { kind: "standalone", token: "test-local" } },
    {
      ...productionAppDependencies,
      connectionSecretStore: createMemoryConnectionSecretStore(),
    },
  );
};

test("the opted-in SQLite API protects its routes, creates a folder project and reopens without PGlite", async () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-app-http-"));
  const previous = process.env.PSTDIO_EXPERIMENTAL_SQLITE;
  const previousHome = process.env.PSTDIO_HOME;
  const headers = { authorization: "Bearer test-local", "content-type": "application/json" };
  try {
    process.env.PSTDIO_HOME = home;
    process.env.PSTDIO_EXPERIMENTAL_SQLITE = "1";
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
      expect((await first.app.request("/v1/projects")).status).toBe(401);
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
    delete process.env.PSTDIO_EXPERIMENTAL_SQLITE;
    await expect(open(home)).rejects.toThrow("SQLite home");
    expect(existsSync(join(home, "pstdio.db.lock.sqlite"))).toBe(false);
    process.env.PSTDIO_EXPERIMENTAL_SQLITE = "1";
    const second = await open(home);
    try {
      await second.extensionsReady;
      await second.startupSettled;
      expect(second.deps.localDevice.deviceId).toBe(device);
      const listing = await second.app.request("/v1/projects", { headers });
      expect(listing.status).toBe(200);
      expect(await listing.json()).toContainEqual(expect.objectContaining({ name: "SQLite pilot" }));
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
    rmSync(home, { recursive: true, force: true });
  }
});
