import { expect, test } from "bun:test";
import { join, resolve } from "node:path";
import {
  applyRuntimeEnvironment,
  expandHomePath,
  normalizeEmbeddedFileName,
  resolvePstDbPath,
  resolvePstHome,
  resolvePstLogPath,
  resolvePstPerformanceEndpoint,
  resolvePstRuntimeDescriptorPath,
  resolvePstStatePath,
  resolvePstStoragePath,
  resolvePstWorkspacesPath,
} from ".";

test("normalizes Windows embedded file names", () => {
  expect(normalizeEmbeddedFileName("..\\..\\pst-db-migration\\vendor\\pglite\\pglite.data")).toBe(
    "../../pst-db-migration/vendor/pglite/pglite.data",
  );
});

test("resolvePstHome uses PSTDIO_HOME when configured", () => {
  expect(
    resolvePstHome({ env: { PSTDIO_HOME: resolve("/tmp/pstdio-home") }, homedir: () => resolve("/home/user") }),
  ).toBe(resolve("/tmp/pstdio-home"));
});

test("resolvePstHome expands PSTDIO_HOME from the user home", () => {
  expect(resolvePstHome({ env: { PSTDIO_HOME: "~/pstdio-dev" }, homedir: () => resolve("/home/user") })).toBe(
    resolve("/home/user/pstdio-dev"),
  );
});

test("resolvePstHome defaults to the user home", () => {
  expect(resolvePstHome({ env: {}, homedir: () => resolve("/home/user") })).toBe(resolve("/home/user/.pstdio"));
});

test("resolvePstHome prefers HOME from env for default paths", () => {
  expect(resolvePstHome({ env: { HOME: resolve("/env/home") }, homedir: () => resolve("/system/home") })).toBe(
    resolve("/env/home/.pstdio"),
  );
});

test("default state paths derive from pstdio home", () => {
  const input = { env: { PSTDIO_HOME: resolve("/tmp/pstdio-home") } };

  expect(resolvePstDbPath(input)).toBe(resolve("/tmp/pstdio-home/pstdio.db"));
  expect(resolvePstLogPath(input)).toBe(resolve("/tmp/pstdio-home/logs.jsonl"));
  expect(resolvePstRuntimeDescriptorPath(input)).toBe(resolve("/tmp/pstdio-home/runtime.json"));
  expect(resolvePstStatePath(input)).toBe(resolve("/tmp/pstdio-home/state"));
  expect(resolvePstStoragePath(input)).toBe(resolve("/tmp/pstdio-home/storage"));
  expect(resolvePstWorkspacesPath(input)).toBe(resolve("/tmp/pstdio-home/workspaces"));
});

test("expandHomePath expands tilde paths", () => {
  expect(expandHomePath("~/project", resolve("/home/user"))).toBe(resolve("/home/user/project"));
});

test("the performance endpoint descriptor belongs to its home", () => {
  const home = resolve("/tmp/pstdio-home");
  expect(resolvePstPerformanceEndpoint({ env: { PSTDIO_HOME: home } })).toBe(
    resolve(home, "performance/endpoint.json"),
  );
});

test("PST_HOME resolves the same state and respects a legacy override, even when empty", () => {
  const HOME = resolve("/home/user");
  const env = { HOME, PST_HOME: "~/short" };
  expect(resolvePstHome({ env })).toBe(join(HOME, "short"));
  expect(resolvePstHome({ env: { ...env, PSTDIO_HOME: "~/existing" } })).toBe(join(HOME, "existing"));
  expect(resolvePstHome({ env: { ...env, PSTDIO_HOME: "" } })).toBe(join(HOME, ".pstdio"));
});

test("the runtime honors script overrides without importing credentials or arbitrary extension variables", () => {
  const env = {
    PST_API_URL: "http://localhost:3000",
    PSTDIO_API_URL: "http://localhost:4000",
    PST_LOG_LEVEL: "info",
    PST_PROJECT_ID: "project",
    PST_API_TOKEN: "private",
    PST_PLUGIN: "custom",
  };
  const expected = { ...env, PSTDIO_LOG_LEVEL: "info", PSTDIO_PROJECT_ID: "project" };
  applyRuntimeEnvironment(env);
  expect(env).toEqual(expected);
});

test("short endpoint settings cannot redirect an explicit port or an existing token", () => {
  const aliases = { PST_API_URL: "https://example.invalid", PST_API_PORT: "4321" };
  for (const override of [
    { PSTDIO_API_PORT: "1234" },
    { PSTDIO_API_TOKEN: "legacy" },
    { PSTDIO_INVOCATION_TOKEN: "legacy" },
    { PSTDIO_API_URL: "" },
  ]) {
    const env = { ...aliases, ...override };
    applyRuntimeEnvironment(env);
    expect(env).toEqual({ ...aliases, ...override });
  }
  const env = { ...aliases };
  applyRuntimeEnvironment(env, "19841");
  expect(env).toEqual(aliases);
  applyRuntimeEnvironment(env);
  expect(env).toMatchObject({ PSTDIO_API_URL: aliases.PST_API_URL, PSTDIO_API_PORT: aliases.PST_API_PORT });
});

test("conflicting credential settings fail without revealing either value", () => {
  const env = { PST_INVOCATION_TOKEN: "first-value", PSTDIO_INVOCATION_TOKEN: "second-value" };
  expect(() => applyRuntimeEnvironment(env)).toThrow(/^Conflicting credentials for PSTDIO_INVOCATION_TOKEN\.$/);
});
