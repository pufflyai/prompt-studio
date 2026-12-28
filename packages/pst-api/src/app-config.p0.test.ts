import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { resolveAppConfig } from "./app-config";

describe("resolveAppConfig", () => {
  test("SQLite requires a private home without inherited database or storage overrides", () => {
    const env = { HOME: resolve("/home/tester"), PSTDIO_DB_ENGINE: "sqlite" };
    const run = (overrides: Record<string, string>) => resolveAppConfig({ env: { ...env, ...overrides } });
    expect(() => run({})).toThrow("isolated");
    expect(() => run({ PSTDIO_HOME: resolve(env.HOME, ".pstdio") })).toThrow("isolated");
    const PSTDIO_HOME = resolve(env.HOME, "trial");
    expect(() => run({ PSTDIO_HOME, PSTDIO_DB_PATH: "other" })).toThrow("paths");
    expect(() => run({ PSTDIO_HOME, PSTDIO_STORAGE_PATH: "other" })).toThrow("paths");
    expect(() => run({ PSTDIO_HOME, PSTDIO_ACCOUNT_FILE: "other" })).toThrow("paths");
    expect(run({ PSTDIO_HOME }).database).toEqual({ engine: "sqlite", path: resolve(PSTDIO_HOME, "pstdio.db") });
  });
  test("standalone hosts default to the public registry", () => {
    expect(resolveAppConfig({ env: {} }).extensions.release).toEqual({
      source: "registry",
      ref: "psx:https://base.prompt.studio/psx",
    });
  });

  test("resolves supported environment values", () => {
    const config = resolveAppConfig({
      env: {
        HOME: resolve("/home/tester"),
        PSTDIO_DB_PATH: "~/data/database",
        PSTDIO_AUTOMATION_RUNS_PER_MINUTE: "12.8",
        PSTDIO_EVENT_BUS_BUFFER_SIZE: "25.9",
        PSTDIO_EXTENSION_RELEASE_REF: "pstdio@1.2.3",
        PSTDIO_EXTENSION_SOURCE_ROOT: "/workspace/pstdio",
        PSTDIO_EXTENSION_WEBVIEW_BUILDS: "0",
        PSTDIO_STORAGE_PATH: "~/data/storage",
        PSTDIO_TERMINAL_ORIGINS: "http://one.test, ,http://two.test",
      },
    });

    expect(config).toEqual({
      automation: { runsPerMinute: 12 },
      database: { path: resolve("/home/tester/data/database") },
      extensions: {
        buildWebviews: false,
        release: { source: "workspace", ref: "pstdio@1.2.3", root: "/workspace/pstdio" },
      },
      storage: { root: resolve("/home/tester/data/storage") },
      sync: { eventBufferSize: 25 },
      transport: { terminalOrigins: ["http://one.test", "http://two.test"] },
    });
  });

  test("uses the caller release ref when the environment does not provide one", () => {
    const config = resolveAppConfig({
      defaultExtensionReleaseRef: "pstdio@2.0.0",
      env: { HOME: resolve("/home/tester") },
    });

    expect(config.extensions.release).toEqual({ source: "git", ref: "pstdio@2.0.0" });
    expect(config.sync.eventBufferSize).toBe(1000);
    expect(config.automation.runsPerMinute).toBe(60);
  });

  test("rejects a workspace source without a release ref", () => {
    expect(() =>
      resolveAppConfig({
        env: { PSTDIO_EXTENSION_SOURCE_ROOT: "/workspace/pstdio" },
      }),
    ).toThrow("PSTDIO_EXTENSION_SOURCE_ROOT requires PSTDIO_EXTENSION_RELEASE_REF");
  });

  test("uses the running source checkout for catalog operations unless a release is configured", () => {
    const defaults = { defaultExtensionReleaseRef: "pstdio@0.48.0", defaultExtensionSourceRoot: "/workspace/repo" };
    expect(resolveAppConfig({ ...defaults, env: {} }).extensions.release).toEqual({
      source: "workspace",
      root: "/workspace/repo",
      ref: "pstdio@0.48.0",
    });
    expect(
      resolveAppConfig({ ...defaults, env: { PSTDIO_EXTENSION_RELEASE_REF: "pstdio@0.49.0" } }).extensions.release,
    ).toEqual({ source: "git", ref: "pstdio@0.49.0" });
    expect(resolveAppConfig({ ...defaults, env: { PSTDIO_EXTENSION_RELEASE_REF: "" } }).extensions.release).toEqual({
      source: "registry",
      ref: "psx:https://base.prompt.studio/psx",
    });
  });
});
