import { expect } from "bun:test";
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { withBackgroundPreparation } from "pst-extensions";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { testProjectHome } from "../../test-utils/test-project-home";
import { enqueueCatalogExtensions } from "./catalog-installation";
import { writeExtension } from "./default-extensions-test-fixtures";
import { syncInstalledExtensionsForProjects } from "./installed-extension-sync";

testProjectHome(
  "catalog selection enables its configured identity while unrelated discovery is blocked",
  async ({ open, root, home, mode }) => {
    if (mode.storage === "records") openSqliteDatabase({ home, experimental: true }).close();
    writeExtension(join(root, "home/extensions/harness-codex"), "custom-codex", undefined, `^${mode.apiVersion}`);
    let background: Promise<unknown> | undefined;
    const entered = Promise.withResolvers<AbortSignal>();
    const release = Promise.withResolvers<void>();
    const gate = Bun.serve({
      port: 0,
      async fetch(request) {
        entered.resolve(request.signal);
        await release.promise;
        return new Response("ready");
      },
    });
    const handle = await open();
    try {
      const created = await handle.app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name: "Selected tool" })),
      });
      expect(created.status).toBe(201);
      const project = await created.json();
      await handle.extensionsReady;
      const unrelated = join(root, "unrelated");
      writeExtension(unrelated, "unrelated", undefined, `^${mode.apiVersion}`);
      await writeFile(
        join(unrelated, "extension.ts"),
        `await fetch(${JSON.stringify(gate.url.href)}); export default {};`,
      );
      await rename(unrelated, join(root, "home/extensions/unrelated"));
      // Start the same background discovery as the root watcher. The file rename can precede
      // native watcher attachment, and catalog selection must still proceed while discovery waits.
      background = withBackgroundPreparation(() =>
        syncInstalledExtensionsForProjects({
          extensionApiMode: handle.deps.extensionApiMode,
          extensionService: handle.deps.extensionService,
          extensionsRoot: join(root, "home/extensions"),
          projectService: handle.deps.projectService,
        }),
      );
      const discovery = await Promise.race([
        entered.promise,
        background.then(() => {
          throw new Error("Unrelated discovery finished before reaching its gate");
        }),
      ]);
      await enqueueCatalogExtensions(handle.deps.extensionInstallations, ["pstdio.custom-codex"], project.id);
      const job = handle.deps.extensionInstallations.list().find((job) => job.projectId === project.id)!;
      expect(job.extensionId).toBe("pstdio.custom-codex");
      await handle.deps.extensionInstallations.wait(job.id);
      expect(discovery.aborted).toBe(false);
      const extensions = await handle.deps.extensionService.listProjectExtensionInstances(project.id);
      expect(
        extensions.find(({ installedSource }) => installedSource.extension_id === "pstdio.custom-codex")?.instance
          .enabled,
      ).toBe(true);
    } finally {
      release.resolve();
      try {
        await background;
      } finally {
        await handle.close();
        gate.stop(true);
      }
    }
  },
);

testProjectHome(
  "explicit catalog selection again re-enables a harness after its completed installation was disabled",
  async ({ open, root, home, mode }) => {
    if (mode.storage === "records") openSqliteDatabase({ home, experimental: true }).close();
    writeExtension(join(root, "home/extensions/harness-codex"), "harness-codex", undefined, `^${mode.apiVersion}`);
    const handle = await open();
    try {
      const created = await handle.app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name: "Reselect harness" })),
      });
      expect(created.status).toBe(201);
      const project = await created.json();
      const choose = async () => {
        await enqueueCatalogExtensions(handle.deps.extensionInstallations, ["pstdio.harness-codex"], project.id);
        await Promise.all(
          handle.deps.extensionInstallations
            .list()
            .filter((job) => job.projectId === project.id)
            .map((job) => handle.deps.extensionInstallations.wait(job.id)),
        );
      };
      const selected = async () =>
        (await handle.deps.extensionService.listProjectExtensionInstances(project.id)).find(
          ({ installedSource }) => installedSource.extension_id === "pstdio.harness-codex",
        )!.instance;
      await choose();
      expect((await selected()).enabled).toBe(true);
      const disabled = await handle.app.request(`/v1/projects/${project.id}/extensions/${(await selected()).id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      expect(disabled.status).toBe(200);
      expect((await selected()).enabled).toBe(false);
      await choose();
      expect((await selected()).enabled).toBe(true);
    } finally {
      await handle.close();
    }
  },
);

testProjectHome(
  "selecting Workspaces shares its installation with project-specific enablement",
  async ({ open, root, home, mode }) => {
    if (mode.storage === "records") openSqliteDatabase({ home, experimental: true }).close();
    const sourceMode = process.env.PSTDIO_DISABLE_EMBED_MANIFEST;
    try {
      process.env.PSTDIO_DISABLE_EMBED_MANIFEST = "1";
      writeExtension(join(root, "home/extensions/pstdio-workspaces"), "workspaces", undefined, `^${mode.apiVersion}`);
      const handle = await open({
        release: { source: "workspace", root: join(import.meta.dir, "../../../../.."), ref: "main" },
      });
      try {
        const created = await handle.app.request("/v1/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(folderProjectInput({ name: "Coding" })),
        });
        expect(created.status).toBe(201);
        const project = await created.json();
        await enqueueCatalogExtensions(handle.deps.extensionInstallations, ["pstdio.workspaces"], project.id);
        const job = handle.deps.extensionInstallations.list().find((job) => job.projectId === project.id)!;
        await handle.deps.extensionInstallations.wait(job.id);
        const selected = (await handle.deps.extensionService.listProjectExtensionInstances(project.id)).find(
          ({ installedSource }) => installedSource.extension_id === "pstdio.workspaces",
        );
        expect(selected).toMatchObject({
          instance: { enabled: true },
          installedSource: { source_path: join(root, "home/extensions/pstdio-workspaces") },
        });
      } finally {
        await handle.close();
      }
    } finally {
      if (sourceMode === undefined) delete process.env.PSTDIO_DISABLE_EMBED_MANIFEST;
      else process.env.PSTDIO_DISABLE_EMBED_MANIFEST = sourceMode;
    }
  },
);
