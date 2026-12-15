import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expectRejection } from "../../test-utils/expect-rejection";
import { extensionInstallFailure } from "./extension-install-failure";
import { installExtensionSource } from "./install-extension-source";
import { makeExtension } from "./install-extension-source-test-fixtures";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "install-source-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("installs sibling directory dependencies without changing the original checkout", async () => {
  const provider = join(root, "packages", "provider");
  const source = join(root, "tools", "consumer");
  mkdirSync(provider, { recursive: true });
  writeFileSync(
    join(provider, "package.json"),
    JSON.stringify({ name: "provider", version: "1.0.0", main: "index.js" }),
  );
  writeFileSync(join(provider, "index.js"), "export const title = 'Ready';");
  makeExtension(source, { dependencies: { provider: "file:../../packages/provider" } });
  const result = await installExtensionSource({
    source,
    env: { ...process.env, PSTDIO_HOME: join(root, "home") },
  });
  expect(readFileSync(join(result.targetPath, "node_modules/provider/index.js"), "utf8")).toContain("Ready");
  expect(existsSync(join(source, "node_modules"))).toBe(false);
  expect(existsSync(join(source, "bun.lock"))).toBe(false);
});

test("a failed install never runs dependency preparation in the author’s folder", async () => {
  const source = join(root, "consumer");
  const provider = join(root, "provider");
  mkdirSync(provider);
  makeExtension(source, { dependencies: { provider: "file:../provider" } });
  await expectRejection(
    installExtensionSource({
      source,
      env: { PSTDIO_HOME: join(root, "home") },
      runCommand: async (_command, _args, { cwd }) => {
        mkdirSync(join(cwd, "node_modules"));
        return { exitCode: 1, stderr: "dependency failure", stdout: "" };
      },
    }),
  ).toThrow("dependency failure");
  expect(existsSync(join(source, "node_modules"))).toBe(false);
});

test("keeps tracked GitHub assets that match the package's ignore rules", async () => {
  const path = join(root, "materialized");
  makeExtension(path);
  writeFileSync(join(path, ".gitignore"), "ticket.md\n");
  const result = await installExtensionSource({
    source: "test.test",
    preparedSource: { path, ref: `https://github.com/acme/test@${"a".repeat(40)}#.` },
    skipInstall: true,
    env: { PSTDIO_HOME: join(root, "home") },
  });
  expect(readFileSync(join(result.targetPath, "ticket.md"), "utf8")).toContain("# ticket");
});

test("distinguishes unavailable PSX from invalid release requests across the preparation worker", async () => {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(null, { status: 502 }) });
  const check = (url: string) =>
    installExtensionSource({
      source: "test.test",
      registrySource: { id: "test.test", url },
      env: { PSTDIO_HOME: join(root, "home") },
    }).catch(extensionInstallFailure);
  try {
    expect(await check(server.url.href)).toMatchObject({ status: 503, body: { code: "registry_unavailable" } });
    expect(await check("http://invalid.example")).toMatchObject({ status: 400 });
  } finally {
    await server.stop(true);
  }
});

test("reviewing an already installed folder validates without writing dependencies in place", async () => {
  const source = join(root, "extensions", "same");
  makeExtension(source, { dependencies: { example: "1.0.0" } });
  const result = await installExtensionSource({
    source,
    env: { PSTDIO_HOME: root },
    reviewedTarget: { id: "test.test", path: source },
    runCommand: async () => {
      throw new Error("unexpected dependency write");
    },
  });
  expect(result.targetPath).toBe(source);
});
