import { expect } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { acceptPreparedRevision, readAcceptedRevision, stopExtensionPreparation } from "pst-extensions";
import { checkCandidateSource } from "../features/extensions/extension-candidate";
import { hashExtensionSourceAsync } from "../features/extensions/extension-runtime";
import { webviewFailures } from "../features/extensions/webview-failures";
import {
  reconcileRestoredSource,
  reloadInstalledSourceBySourcePath,
  reportWebviewBuildFailure,
  reportWebviewBuildSuccess,
} from "./extension-reload";
import { testExtensionServices } from "./extension-services.test-fixture";

testExtensionServices(
  "a rejected webview reload reports its build error while retaining the accepted tool and can recover",
  async ({ extensionApiMode, installedExtensionSourcesService: sources }, root) => {
    const previousHome = process.env.PSTDIO_HOME;
    process.env.PSTDIO_HOME = join(root, "home");
    try {
      const source = join(root, "source");
      mkdirSync(source);
      writeFileSync(
        join(source, "package.json"),
        JSON.stringify({
          name: "reload-view",
          publisher: "test",
          version: "1.0.0",
          main: "./extension.ts",
          engines: { pstdio: `^${extensionApiMode.apiVersion}` },
        }),
      );
      writeFileSync(
        join(source, "extension.ts"),
        `export default { views: [{ id: "page", ref: { kind: "view", id: "page" }, title: "Page", body: { kind: "webview", entry: { kind: "package-asset", path: "./view.ts", baseUrl: import.meta.url } } }] };`,
      );
      const view = join(source, "view.ts");
      writeFileSync(view, 'document.body.textContent = "Accepted view";');
      const initial = await checkCandidateSource(source, undefined, { extensionApiMode });
      expect(initial.check.errorCount).toBe(0);
      expect(initial.loaded?.preparedRevision?.webviews).toBeDefined();
      const accepted = initial.loaded!.preparedRevision!;
      await acceptPreparedRevision(source, accepted);
      const oldModule = join(Object.values(accepted.webviews!)[0]!.distDir, "module.js");
      expect(readFileSync(oldModule, "utf8")).toContain("Accepted view");
      await sources.register({
        display_name: "Reload view",
        extension_id: "test.reload-view",
        install_name: "reload-view",
        manifest_json: initial.loaded!.manifest,
        source_hash: accepted.sourceHash,
        source_kind: "local_path",
        source_path: source,
        source_ref: null,
        status: "loaded",
        loaded_revision: "working-revision",
        version: "1.0.0",
      });
      const deps = {
        extensionApiMode,
        installedExtensionSourcesService: sources,
        emitInstalledSource: () => {},
        notifyInstalledSourcesChanged: async () => {},
      };
      const reload = () => reloadInstalledSourceBySourcePath(deps, source);
      const currentRow = async () => (await sources.getBySourcePath(source))!;
      const expected = async () => ({
        sourcePath: source,
        sourceHash: accepted.sourceHash,
        updatedAt: (await currentRow()).updated_at,
      });
      const id = (await currentRow()).id;
      for (const name of ["page", "other"])
        await reportWebviewBuildFailure(deps, id, name, new Error(`broken ${name}`), await expected());
      writeFileSync(view, "export const broken = ;");
      const rejected = await reload();
      expect(rejected.installedSource).toMatchObject({
        status: "error",
        source_hash: accepted.sourceHash,
        loaded_revision: "working-revision",
        last_error_json: { code: "extension_webview_build_failed" },
      });
      expect((await readAcceptedRevision(source, extensionApiMode))?.id).toBe(accepted.id);
      expect(readFileSync(oldModule, "utf8")).toContain("Accepted view");
      const failures = async () => webviewFailures((await currentRow()).last_error_json).map((item) => item.webviewId);
      expect(await failures()).toEqual(["other", "page"]);
      await reportWebviewBuildSuccess(deps, id, "page", await expected());
      expect(await failures()).toEqual(["other"]);
      const reconcile = async () =>
        reconcileRestoredSource(sources, await currentRow(), await hashExtensionSourceAsync(source));
      expect(await reconcile()).toBeUndefined();
      writeFileSync(view, 'document.body.textContent = "Accepted view";');
      expect(await reconcile()).toMatchObject({ status: "error", last_error_json: { webviewId: "other" } });
      await reportWebviewBuildSuccess(deps, id, "other", await expected());
      expect(await failures()).toEqual([]);
      expect(await currentRow()).toMatchObject({ status: "loaded", last_error_json: null });
      writeFileSync(view, "export const broken = ;");
      const concurrent = await reloadInstalledSourceBySourcePath(
        {
          ...deps,
          checkExtension: async () => {
            const result = await checkCandidateSource(source, undefined, { extensionApiMode });
            await reportWebviewBuildSuccess(deps, id, "other", await expected());
            return result;
          },
        },
        source,
      );
      expect(concurrent.installedSource.last_error_json?.rejectedSourceHash).toBe(
        await hashExtensionSourceAsync(source),
      );
      const late = await reloadInstalledSourceBySourcePath(
        {
          ...deps,
          checkExtension: async () => {
            const result = await checkCandidateSource(source, undefined, { extensionApiMode });
            writeFileSync(view, 'document.body.textContent = "Accepted view";');
            await reconcile();
            return result;
          },
        },
        source,
      );
      expect(late.installedSource).toMatchObject({ status: "loaded", last_error_json: null });
      expect(await currentRow()).toMatchObject({ status: "loaded", last_error_json: null });
      writeFileSync(view, 'document.body.textContent = "Repaired view";');
      const repaired = await reload();
      expect(repaired.installedSource).toMatchObject({ status: "loaded", last_error_json: null });
      expect(repaired.installedSource.loaded_revision).not.toBe("working-revision");
      const current = await readAcceptedRevision(source, extensionApiMode);
      expect(current?.id).not.toBe(accepted.id);
      expect(readFileSync(join(Object.values(current!.webviews!)[0]!.distDir, "module.js"), "utf8")).toContain(
        "Repaired view",
      );
    } finally {
      try {
        await stopExtensionPreparation();
      } finally {
        if (previousHome === undefined) delete process.env.PSTDIO_HOME;
        else process.env.PSTDIO_HOME = previousHome;
      }
    }
  },
);
