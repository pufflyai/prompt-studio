import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadExtensionSources, normalizeExtensionSources } from "pstdio-extensions";
import { recordPublishedWebviewRevision } from "pstdio-extensions/prepared-cache";
import { createApp, webviewAccess, writeExtension } from "./test-utils/webview-asset-app";
import { buildWorkbenchExtensionMetadata } from "./workbench-extension-metadata";

for (const missingOutput of [false, true]) {
  test(`metadata preserves first-use preparation ${missingOutput ? "after published output is lost" : "before publication"}`, async () => {
    const root = mkdtempSync(join(tmpdir(), "webview-first-use-"));
    const sourcePath = join(root, "source");
    const cacheRoot = join(root, "cache");
    const dist = join(cacheRoot, "installed-lab", "pstdio.lab.view.labPage", "dist");
    writeExtension(sourcePath, "./src/main.tsx");
    mkdirSync(dist, { recursive: true });
    if (missingOutput) recordPublishedWebviewRevision(dist, "lost-publication");
    try {
      const loaded = await loadExtensionSources({
        extensionPackages: [{ path: sourcePath, sourceKind: "local_path" }],
      });
      const runtime = normalizeExtensionSources(loaded.sources, loaded.diagnostics);
      const metadata = buildWorkbenchExtensionMetadata({
        runtime,
        installedExtensionIdsByExtensionId: new Map([["pstdio.lab", "installed-lab"]]),

        installNamesByExtensionId: new Map(),
        webviewUrlIssuer: webviewAccess,
        webviewCacheRoot: cacheRoot,
      });
      const body = metadata.views[0]!.body;
      if (body.kind !== "webview") throw new Error("Expected webview");
      let preparations = 0;
      const app = createApp({
        cacheRoot,
        sourcePath,
        ensureWebviews: async () => {
          preparations++;
          writeFileSync(join(dist, "module.js"), "export default 'prepared';");
          writeFileSync(join(dist, "module.css"), "body {color: black}");
          recordPublishedWebviewRevision(dist, "actual-view-revision");
        },
      });
      const module = await app.request(body.webview.moduleUrl);
      expect(module.status).toBe(200);
      expect(await module.text()).toContain("prepared");
      expect((await app.request(body.webview.styles![0]!)).status).toBe(307);
      expect(preparations).toBe(2);
      const pinned = webviewAccess.assetUrl(
        { installedExtensionId: "installed-lab", webviewId: "pstdio.lab.view.labPage" },
        "module.js",
        "actual-view-revision",
      );
      if (missingOutput) rmSync(join(dist, "module.js"));
      expect((await app.request(pinned)).status).toBe(200);
      const recovered = preparations;
      expect(recovered).toBe(missingOutput ? 3 : 2);
      rmSync(join(dist, "module.js"));
      expect((await app.request(pinned)).status).toBe(200);
      expect(preparations).toBe(recovered);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
