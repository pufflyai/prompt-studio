import { afterEach, expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { installExtensionSource, removePathBestEffort } from "./install-extension-source";
import { makeExtension } from "./install-extension-source-test-fixtures";
import { promotePreparedSource } from "./promote-extension-source";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const createTree = () => {
  const root = mkdtempSync(join(tmpdir(), "extension-update-responsiveness-"));
  roots.push(root);
  const prepared = join(root, "staging/tool");
  for (let index = 0; index < 100; index++) {
    const dependency = join(prepared, "node_modules", `dependency-${index}`, "lib");
    mkdirSync(dependency, { recursive: true });
    writeFileSync(join(dependency, "index.js"), "export default {};\n");
  }
  return { root, prepared };
};

test("removes the previous extension dependencies before cleanup completes", async () => {
  const { root } = createTree();
  await removePathBestEffort(root);

  expect(existsSync(root)).toBe(false);
});

test("waits for pending cleanup while unrelated event-loop work can run", async () => {
  const { root } = createTree();
  const gate = Promise.withResolvers<void>();
  let completed = false;
  // Hold cleanup explicitly: fast filesystem operations can finish before an immediate runs.
  const cleanup = removePathBestEffort(root, async (path) => {
    await gate.promise;
    await rm(path, { recursive: true, force: true });
  }).then(() => {
    completed = true;
  });

  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(completed).toBe(false);
    expect(existsSync(root)).toBe(true);
  } finally {
    gate.resolve();
    await cleanup;
  }
  expect(completed).toBe(true);
  expect(existsSync(root)).toBe(false);
});

test("promotes an extension with nested dependencies", async () => {
  const { root, prepared } = createTree();
  const installed = join(root, "extensions/tool");
  mkdirSync(join(root, "extensions"));
  await promotePreparedSource(prepared, installed, false, false);

  expect(existsSync(join(installed, "node_modules/dependency-99/lib/index.js"))).toBe(true);
});

test("replaces multiple extensions concurrently without retaining old dependencies or staging folders", async () => {
  const home = mkdtempSync(join(tmpdir(), "concurrent-extension-updates-"));
  roots.push(home);
  const sources = ["notes", "artifacts"].map((name) => {
    const { root, prepared } = createTree();
    const target = join(home, "extensions", name);
    mkdirSync(join(home, "extensions"), { recursive: true });
    // The old install has dependencies; the replacement no longer needs them.
    const source = join(root, name);
    mkdirSync(source);
    const manifest = {
      name,
      publisher: "test",
      main: "./extension.ts",
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
    };
    writeFileSync(join(prepared, "package.json"), JSON.stringify({ ...manifest, version: "1.0.0" }));
    writeFileSync(join(prepared, "extension.ts"), "export default {};\n");
    writeFileSync(join(source, "package.json"), JSON.stringify({ ...manifest, version: "2.0.0" }));
    writeFileSync(join(source, "extension.ts"), "export default { commands: [] };\n");
    return { source, prepared, target };
  });
  for (const { prepared, target } of sources) await promotePreparedSource(prepared, target, false, false);

  await Promise.all(
    sources.map(({ source, target }) =>
      installExtensionSource({ source, force: true, skipInstall: true, env: { PSTDIO_HOME: home } }).then((result) => {
        expect(result.targetPath).toBe(target);
        expect(result.metadata.version).toBe("2.0.0");
      }),
    ),
  );

  for (const { target } of sources) {
    expect(readFileSync(join(target, "extension.ts"), "utf8")).toContain("commands: []");
    expect(existsSync(join(target, "node_modules"))).toBe(false);
  }
  expect(readdirSync(home).sort()).toEqual([".extension-source-locks", "cache", "extensions"]);
  // Coordination directories stay so other processes can safely join them;
  // completed replacements must leave no active or waiting ownership claims.
  const locks = join(home, ".extension-source-locks");
  for (const entry of readdirSync(locks, { withFileTypes: true }))
    if (entry.isDirectory()) expect(readdirSync(join(locks, entry.name))).toEqual([]);
});

test("an update succeeds while a peer reads its preparation record on Windows", async () => {
  const home = mkdtempSync(join(tmpdir(), "extension-update-reader-"));
  roots.push(home);
  const target = join(home, "extensions", "tool");
  const source = join(home, "tool");
  makeExtension(target, { version: "1.0.0" });
  makeExtension(source, { version: "2.0.0" });
  const records = join(home, "cache", "extension-stages");
  const rename = fs.renameSync;
  // A Windows reader can deny replacement of an existing record during recovery.
  using _reader = spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (dirname(String(to)) === records && existsSync(to)) {
      throw Object.assign(new Error("Cannot replace an open record"), { code: "EPERM" });
    }
    rename(from, to);
  });
  const previous = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = home;
  try {
    const result = await installExtensionSource({
      source,
      force: true,
      skipInstall: true,
      isPackagedRuntime: () => false,
    });
    expect(result.targetPath).toBe(target);
    expect(JSON.parse(readFileSync(join(target, "package.json"), "utf8")).version).toBe("2.0.0");
    expect(readdirSync(records)).toEqual([]);
  } finally {
    if (previous === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previous;
  }
});
