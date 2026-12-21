import { expect } from "bun:test";
import { join } from "node:path";
import { writeExtension } from "../features/extensions/default-extensions-test-fixtures";
import { hashExtensionSource, loadExtensionSource } from "../features/extensions/extension-runtime";
import { createTestExtensionSource } from "../features/extensions/test-utils/create-test-extension-source";
import { expectRejection } from "../test-utils/expect-rejection";
import { testWithProjectFixture } from "../test-utils/test-project-home";
import { ProjectNotFoundError } from "./extension-service";

const testRemoval = testWithProjectFixture((handle, root) => ({ handle, root }));
testRemoval(
  "a project removed while its folder extension syncs leaves no installed source behind",
  async ({ handle, root }) => {
    const { deps } = handle;
    const project = await deps.projectService.create({ name: "Removed during sync" });
    const sourcePath = createTestExtensionSource({
      extensionApiMode: deps.extensionApiMode,
      displayName: "Folder lab",
      installName: "folder-lab",
      name: "folder-lab",
      root: join(root, "project", ".pstdio"),
    });
    const loaded = await loadExtensionSource(sourcePath, { extensionApiMode: deps.extensionApiMode });
    // The project disappears right after the sync confirms it, as when a removal runs alongside.
    const get = deps.projectService.get;
    let removed = false;
    deps.projectService.get = async (id: string) => {
      const found = await get(id);
      if (!removed && id === project.id) {
        removed = true;
        await deps.projectService.delete(project.id);
      }
      return found;
    };
    try {
      const failed = await deps.extensionService
        .syncInstalledSourceForProject({
          displayName: loaded.metadata.displayName,
          extensionId: loaded.metadata.id,
          installName: "folder-lab",
          manifest: loaded.manifest,
          name: loaded.metadata.name,
          projectId: project.id,
          sourceHash: hashExtensionSource(sourcePath),
          sourceKind: "local_path",
          sourcePath,
          version: loaded.metadata.version ?? null,
        })
        .catch((error: Error) => error);
      expect(failed).toBeInstanceOf(ProjectNotFoundError);
    } finally {
      deps.projectService.get = get;
    }
    const installed = (await deps.installedExtensionSourcesService.list()).map((row) => row.source_path);
    expect(installed).not.toContain(sourcePath);
  },
);

testRemoval(
  "removing the last project during discovery preserves an already installed user extension",
  async ({ handle }) => {
    const { deps } = handle;
    const project = await deps.projectService.create({ name: "Last project" });
    const sourcePath = join(process.env.PSTDIO_HOME!, "extensions", "user-tool");
    writeExtension(sourcePath, "user-tool", "user", `^${deps.extensionApiMode.apiVersion}`);
    const loaded = await loadExtensionSource(sourcePath, { extensionApiMode: deps.extensionApiMode });
    const source = {
      displayName: loaded.metadata.displayName,
      extensionId: loaded.metadata.id,
      installName: "user-tool",
      manifest: loaded.manifest,
      name: loaded.metadata.name,
      sourceHash: hashExtensionSource(sourcePath),
      sourcePath,
      version: loaded.metadata.version,
    };
    const registered = await deps.extensionService.registerInstalledSource(source);
    const get = deps.projectService.get;
    let removed = false;
    deps.projectService.get = async (id) => {
      const found = await get(id);
      if (!removed && id === project.id) {
        removed = true;
        const response = await handle.app.request(`/v1/projects/${id}`, { method: "DELETE" });
        expect(response.status).toBe(204);
      }
      return found;
    };
    try {
      await expectRejection(
        deps.extensionService.syncInstalledSourceForProject({ ...source, projectId: project.id }),
      ).toBeInstanceOf(ProjectNotFoundError);
    } finally {
      deps.projectService.get = get;
    }
    expect(await get(project.id)).toBeNull();
    expect(await deps.installedExtensionSourcesService.get(registered.id)).toMatchObject({ source_path: sourcePath });
  },
);
