import { afterEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expectRejection } from "../../test-utils/expect-rejection";
import type { ExtensionsRouteDeps } from "./deps";
import { buildExtensionWebview } from "./extension-webview-builder";
import { installExtensionSource } from "./install-extension-source";
import type { ProjectExtensionRuntimeSnapshot } from "./project-extension-runtime-snapshot";
import { writeExtension } from "./test-utils/webview-build-fixture";
import { completeUpgradeActivation, prepareUpgradeActivation } from "./upgrade-activation";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

test("a failed webview activation preserves the previous extension and its working view", async () => {
  const root = await mkdtemp(join(tmpdir(), "extension-upgrade-activation-"));
  roots.push(root);
  const source = join(root, "source");
  const write = async (version: string) => {
    writeExtension(source, { main: "src/main.tsx" }, { version });
    const path = join(source, "extension.ts");
    await writeFile(
      path,
      (await readFile(path, "utf8")).replace('id: "main",', 'id: "main", ref: { kind: "view", id: "main" },'),
    );
  };
  await write("1.0.0");
  const options = { source, installName: "pstdio.lab", env: { PSTDIO_HOME: join(root, "home") }, skipInstall: true };
  const installed = await installExtensionSource(options);
  expect(
    (
      await buildExtensionWebview({
        entryPath: join(installed.targetPath, "src/main.tsx"),
        outdir: join(root, "previous-view"),
        signal: new AbortController().signal,
      })
    ).success,
  ).toBe(true);
  const previous = await readFile(join(installed.targetPath, "src/main.tsx"), "utf8");
  await write("1.0.1");
  await writeFile(join(source, "src/main.tsx"), "const = ;");
  await expectRejection(installExtensionSource({ ...options, force: true })).toThrow("webview");
  expect(JSON.parse(await readFile(join(installed.targetPath, "package.json"), "utf8")).version).toBe("1.0.0");
  expect(await readFile(join(installed.targetPath, "src/main.tsx"), "utf8")).toBe(previous);
});

test("an upgrade activates once a reload that was still replacing indexes publishes", async () => {
  const installedSource = {
    id: "source-2",
    extension_id: "pstdio.lab",
    source_path: "/extensions/pstdio-lab",
    source_hash: "hash-2",
    source_ref: null,
    version: "2.0.0",
  };
  const current = { instance: { id: "instance", enabled: true }, installedSource };
  const snapshot = (version: string, stale: ProjectExtensionRuntimeSnapshot["stale"]) =>
    ({
      stale,
      enabledSources: [current],
      runtime: {
        diagnostics: [],
        extensions: [{ id: "pstdio.lab", sourcePath: "/extensions/pstdio-lab/extension.ts", version }],
      },
    }) as unknown as ProjectExtensionRuntimeSnapshot;
  const reloads = [
    snapshot("1.0.0", {
      code: "extension_runtime_load_failed",
      message: "Extension index replacement is in progress.",
    }),
    snapshot("2.0.0", null),
  ];
  const preferences = new Map<string, unknown>();
  const deps = {
    preferencesDBService: {
      get: async ({ key }: { key: string }) => (preferences.has(key) ? { value: preferences.get(key) } : null),
      set: async ({ key, value }: { key: string; value: unknown }) => void preferences.set(key, value),
      remove: async ({ key }: { key: string }) => void preferences.delete(key),
    },
    extensionRuntimeCatalog: { ensureReady: async () => reloads.shift() ?? snapshot("2.0.0", null) },
  } as unknown as ExtensionsRouteDeps;
  const operation = await prepareUpgradeActivation(deps, "project", current as never);

  await completeUpgradeActivation(deps, "project", current as never, operation, false);

  expect(reloads).toHaveLength(0);
  expect(preferences.size).toBe(0);
});
