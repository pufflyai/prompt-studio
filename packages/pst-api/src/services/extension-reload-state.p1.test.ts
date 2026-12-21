import { describe, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { reloadInstalledSourceBySourcePath } from "./extension-reload";
import { testExtensionServices } from "./extension-services.test-fixture";

const writeExtension = (root: string, enginesPstdio: string) => {
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "reload-state",
      version: "1.0.0",
      displayName: "Reload State",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: enginesPstdio },
    }),
  );
  writeFileSync(join(root, "extension.ts"), "export default {};\n");
};

describe("reloadInstalledSourceBySourcePath published state", () => {
  testExtensionServices(
    "does not expose loaded state or a new revision before runtime refresh completes",
    async ({ installedExtensionSourcesService: sources, extensionApiMode }, tempRoot) => {
      const root = join(tempRoot, "source");
      writeExtension(root, `^${extensionApiMode.apiVersion}`);
      const registered = await sources.register({
        display_name: "Reload State",
        extension_id: "pstdio.reload-state",
        install_name: "reload-state-pending",
        loaded_revision: "published-revision",
        manifest_json: {},
        source_hash: "old-hash",
        source_kind: "local_path",
        source_path: root,
        source_ref: null,
        status: "loaded",
        version: "1.0.0",
      });
      let markRefreshStarted = () => {};
      const refreshStarted = new Promise<void>((resolve) => {
        markRefreshStarted = resolve;
      });
      let finishRefresh = () => {};
      const refreshFinished = new Promise<void>((resolve) => {
        finishRefresh = resolve;
      });

      const reload = reloadInstalledSourceBySourcePath(
        {
          extensionApiMode,
          emitInstalledSource: () => {},
          installedExtensionSourcesService: sources,
          notifyInstalledSourcesChanged: async () => {
            markRefreshStarted();
            await refreshFinished;
          },
        },
        root,
      );

      try {
        await refreshStarted;
        expect(await sources.get(registered.id)).toMatchObject({
          last_error_json: null,
          loaded_revision: "published-revision",
          status: "pending",
        });
      } finally {
        finishRefresh();
      }
      const result = await reload;
      expect(result.installedSource.status).toBe("loaded");
      expect(result.installedSource.loaded_revision).not.toBe("published-revision");
    },
  );

  testExtensionServices(
    "emits the state produced after runtime refresh completes",
    async ({ installedExtensionSourcesService: sources, extensionApiMode }, tempRoot) => {
      const root = join(tempRoot, "source");
      writeExtension(root, `^${extensionApiMode.apiVersion}`);
      await sources.register({
        display_name: "Reload State",
        extension_id: "pstdio.reload-state",
        install_name: "reload-state",
        manifest_json: {},
        source_hash: "old-hash",
        source_kind: "local_path",
        source_path: root,
        source_ref: null,
        status: "loaded",
        version: "1.0.0",
      });
      const emitted: unknown[] = [];

      const result = await reloadInstalledSourceBySourcePath(
        {
          extensionApiMode,
          emitInstalledSource: (source) => emitted.push(source),
          installedExtensionSourcesService: sources,
          notifyInstalledSourcesChanged: async (sourcePath) => {
            const source = await sources.getBySourcePath(sourcePath ?? "");
            if (!source) throw new Error("Installed source disappeared during refresh.");
            await sources.updateLoadState(source.id, { loaded_revision: "published-revision" });
          },
        },
        root,
      );

      expect(result.installedSource.loaded_revision).toBe("published-revision");
      expect(emitted).toHaveLength(1);
      expect(emitted[0]).toMatchObject({ loaded_revision: "published-revision" });
    },
  );

  testExtensionServices(
    "reports why the changed source failed validation",
    async ({ installedExtensionSourcesService: sources, extensionApiMode }, tempRoot) => {
      const root = join(tempRoot, "source");
      writeExtension(root, "^0.0.9");
      await sources.register({
        display_name: "Reload State",
        extension_id: "pstdio.reload-state",
        install_name: "reload-state-incompatible",
        manifest_json: {},
        source_hash: "old-hash",
        source_kind: "local_path",
        source_path: root,
        source_ref: null,
        status: "loaded",
        version: "1.0.0",
      });

      const result = await reloadInstalledSourceBySourcePath(
        {
          extensionApiMode,
          emitInstalledSource: () => {},
          installedExtensionSourcesService: sources,
          notifyInstalledSourcesChanged: async () => {},
        },
        root,
      );

      expect(result.installedSource.status).toBe("error");
      expect(result.installedSource.last_error_json).toMatchObject({
        code: "extension_manifest_unsupported_api_version",
        message: expect.stringContaining(`add "^${extensionApiMode.apiVersion}" to engines.pstdio`),
      });
    },
  );
});
