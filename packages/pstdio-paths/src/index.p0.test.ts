import { expect, test } from "bun:test";
import { join, resolve } from "node:path";
import {
  applyRuntimeEnvironment,
  expandHomePath,
  normalizeEmbeddedFileName,
  resolvePstdioDbPath,
  resolvePstdioHome,
  resolvePstdioLogPath,
  resolvePstdioPerformanceEndpoint,
  resolvePstdioRuntimeDescriptorPath,
  resolvePstdioStatePath,
  resolvePstdioStoragePath,
  resolvePstdioWorkspacesPath,
} from ".";

test("normalizes Windows embedded file names", () => {
  expect(normalizeEmbeddedFileName("..\\..\\pstdio-db\\vendor\\pglite\\pglite.data")).toBe(
    "../../pstdio-db/vendor/pglite/pglite.data",
  );
});

test("resolvePstdioHome uses PSTDIO_HOME when configured", () => {
  expect(
    resolvePstdioHome({ env: { PSTDIO_HOME: resolve("/tmp/pstdio-home") }, homedir: () => resolve("/home/user") }),
  ).toBe(resolve("/tmp/pstdio-home"));
});

test("resolvePstdioHome expands PSTDIO_HOME from the user home", () => {
  expect(resolvePstdioHome({ env: { PSTDIO_HOME: "~/pstdio-dev" }, homedir: () => resolve("/home/user") })).toBe(
    resolve("/home/user/pstdio-dev"),
  );
});

test("resolvePstdioHome defaults to the user home", () => {
  expect(resolvePstdioHome({ env: {}, homedir: () => resolve("/home/user") })).toBe(resolve("/home/user/.pstdio"));
});

test("resolvePstdioHome prefers HOME from env for default paths", () => {
  expect(resolvePstdioHome({ env: { HOME: resolve("/env/home") }, homedir: () => resolve("/system/home") })).toBe(
    resolve("/env/home/.pstdio"),
  );
});

test("default state paths derive from pstdio home", () => {
  const input = { env: { PSTDIO_HOME: resolve("/tmp/pstdio-home") } };

  expect(resolvePstdioDbPath(input)).toBe(resolve("/tmp/pstdio-home/pstdio.db"));
  expect(resolvePstdioLogPath(input)).toBe(resolve("/tmp/pstdio-home/logs.jsonl"));
  expect(resolvePstdioRuntimeDescriptorPath(input)).toBe(resolve("/tmp/pstdio-home/runtime.json"));
  expect(resolvePstdioStatePath(input)).toBe(resolve("/tmp/pstdio-home/state"));
  expect(resolvePstdioStoragePath(input)).toBe(resolve("/tmp/pstdio-home/storage"));
  expect(resolvePstdioWorkspacesPath(input)).toBe(resolve("/tmp/pstdio-home/workspaces"));
});

test("expandHomePath expands tilde paths", () => {
  expect(expandHomePath("~/project", resolve("/home/user"))).toBe(resolve("/home/user/project"));
});

test("the performance endpoint descriptor belongs to its home", () => {
  const home = resolve("/tmp/pstdio-home");
  expect(resolvePstdioPerformanceEndpoint({ env: { PSTDIO_HOME: home } })).toBe(
    resolve(home, "performance/endpoint.json"),
  );
});

test("PST_HOME resolves the same state and respects a legacy override, even when empty", () => {
  const HOME = resolve("/home/user");
  const env = { HOME, PST_HOME: "~/short" };
  expect(resolvePstdioHome({ env })).toBe(join(HOME, "short"));
  expect(resolvePstdioHome({ env: { ...env, PSTDIO_HOME: "~/existing" } })).toBe(join(HOME, "existing"));
  expect(resolvePstdioHome({ env: { ...env, PSTDIO_HOME: "" } })).toBe(join(HOME, ".pstdio"));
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
