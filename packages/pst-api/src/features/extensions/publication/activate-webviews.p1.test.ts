import { expect } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { testProjectHome } from "../../../test-utils/test-project-home";
import { createTestExtensionSource } from "../test-utils/create-test-extension-source";
import { activatePublishedSet } from "./activate";
import { openPublishedCatalog } from "./catalog";
import { packExtension } from "./package";

testProjectHome(
  "published webview activation emits the completed build state and retains the immutable package identity",
  async ({ root, mode, open }) => {
    const app = await open({ buildWebviews: true });
    try {
      const project = await app.deps.projectService.create({ name: "Published webview" });
      const source = createTestExtensionSource({
        extensionApiMode: mode,
        root,
        installName: "webview",
        name: "webview",
        displayName: "Webview",
      });
      await writeFile(join(source, "view.ts"), "export const value = 1;");
      await writeFile(
        join(source, "extension.ts"),
        `export default { views: [{ id: "page", ref: { kind: "view", id: "page" }, title: "Page", body: { kind: "webview", entry: { kind: "package-asset", path: "./view.ts", baseUrl: import.meta.url } } }] };`,
      );
      const bytes = await packExtension(source);
      const asset = await (await openPublishedCatalog(app.deps, project.id)).assets.stage({
        operationId: crypto.randomUUID(),
        source: bytes,
      });
      const emitted: { id: string; loaded_revision: string | null }[] = [];
      const stop = app.deps.eventBus.subscribe((event) => {
        if (event.table === "installed_extension_sources" && event.op === "set")
          emitted.push(event.data as (typeof emitted)[number]);
      });
      try {
        await activatePublishedSet(app.deps, project.id, [
          {
            publication: { extensionId: "test.webview", revision: asset.sha256, version: "0.0.0", enabled: true },
            asset,
          },
        ]);
        const current = (await app.deps.extensionService.listProjectExtensionInstances(project.id))[0]!.installedSource;
        expect(current.source_ref).toBe(`pstdio-published:${asset.sha256}`);
        expect(emitted.filter((row) => row.id === current.id).at(-1)?.loaded_revision).toBe(current.loaded_revision);
      } finally {
        stop();
      }
    } finally {
      await app.close();
    }
  },
);
