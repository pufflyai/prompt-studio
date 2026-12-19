import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { createExtensionWebviewBuildManager } from "./extension-webview-build-manager";
import { inspectWebviewSource } from "./extension-webview-source-inspection";

// Reaching the first build starts a preparation worker and evaluates the extension twice. That took
// 1.2 s on a loaded Windows runner, so the wait allows 5 s for the build to start.
const waitFor = async (predicate: () => boolean, message: string) => {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await Bun.sleep(5);
  }
  throw new Error(message);
};

const writeExtension = (root: string) => {
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "lab",
      version: "1.0.0",
      displayName: "Lab",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
    }),
  );
  writeFileSync(join(root, "src/main.tsx"), "console.log('webview');");
  writeFileSync(
    join(root, "extension.ts"),
    `export default {
      views: [{
        id: "labPage",
        title: "labPage",
        body: { kind: "webview", entry: { kind: "package-asset", path: "./src/main.tsx", baseUrl: import.meta.url } },
      }],
    };`,
  );
};

describe("createExtensionWebviewBuildManager dispose", () => {
  test("aborts active build commands", async () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-webview-refresh-abort-test-"));
    const sourcePath = join(root, "extension");
    writeExtension(sourcePath);
    let runCount = 0;
    let buildSignal: AbortSignal | undefined;

    const manager = createExtensionWebviewBuildManager({
      listInstalledSources: async () => [
        {
          updated_at: "2026-10-16T00:00:00.000Z",

          id: "installed-lab",
          install_name: "extension-lab",
          source_hash: "hash-1",
          source_path: sourcePath,
        },
      ],
      reportBuildFailure: async () => {
        return "reported";
      },
      reportBuildSuccess: async () => {
        return "reported";
      },
      buildWebview: async (input) => {
        runCount++;
        buildSignal = input.signal;
        await Promise.race([
          new Promise<void>((resolve) => input.signal.addEventListener("abort", () => resolve(), { once: true })),
          Bun.sleep(20),
        ]);
        return { success: false, details: "aborted" };
      },
      webviewCacheRoot: join(root, "cache"),
    });

    try {
      const refresh = manager.ensure("installed-lab");
      await waitFor(() => runCount === 1, "Timed out waiting for build.");

      manager.dispose();
      await refresh;

      expect(buildSignal?.aborted).toBe(true);
    } finally {
      manager.dispose();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("does not start build commands after dispose while loading the extension source", async () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-webview-load-dispose-test-"));
    const sourcePath = join(root, "extension");
    writeExtension(sourcePath);
    const loading = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let runCount = 0;
    let inspectedCleanly = false;

    const manager = createExtensionWebviewBuildManager({
      inspectSource: async (path) => {
        const source = inspectWebviewSource(path);
        loading.resolve();
        const [loaded] = await Promise.all([source, release.promise]);
        inspectedCleanly = !loaded.diagnostics.some((diagnostic) => diagnostic.severity === "error");
        return loaded;
      },
      listInstalledSources: async () => [
        {
          updated_at: "2026-10-16T00:00:00.000Z",

          id: "installed-lab",
          install_name: "extension-lab",
          source_hash: "hash-1",
          source_path: sourcePath,
        },
      ],
      reportBuildFailure: async () => {
        return "reported";
      },
      reportBuildSuccess: async () => {
        return "reported";
      },
      buildWebview: async () => {
        runCount++;
        return { success: true, details: "" };
      },
      webviewCacheRoot: join(root, "cache"),
    });

    try {
      const refresh = manager.ensure("installed-lab");
      await loading.promise;
      manager.dispose();
      release.resolve();
      await refresh;

      expect(inspectedCleanly).toBe(true);
      expect(runCount).toBe(0);
    } finally {
      release.resolve();
      manager.dispose();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
