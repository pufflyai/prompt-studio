import { expect } from "bun:test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { testProjectHome } from "../../test-utils/test-project-home";
import { restoreProjectArtifacts } from "./project-artifacts";

for (const files of ["read", "none"] as const) {
  testProjectHome(
    `project setup preserves local providers with ${files} file access`,
    async ({ open, root: directory }) => {
      const root = join(directory, "folder");
      await mkdir(root);
      const app = await open();
      try {
        const project = await app.deps.projectService.create({ name: "Provided folder" });
        const workspace = await app.deps.workspaceService.ensureDefault({
          project_id: project.id,
          name: "Project folder",
          root_path: root,
        });
        const capabilities = { files, diff: false, merge: false, rebase: false, delete: false };
        await app.deps.workspaceService.updateProviderProjection(workspace.id, {
          provider_state: "ready",
          execution_kind: "local",
          root_path: root,
          provider_capabilities_json: capabilities,
        });
        await app.deps.workspaceService.setInitializing(workspace.id, true);
        await restoreProjectArtifacts(app.deps, project.id, workspace.id);
        expect((await app.deps.workspaceService.get(workspace.id))?.provider_capabilities_json).toEqual(capabilities);
        expect(await Bun.file(join(root, ".pstdio/extension-storage")).exists()).toBe(false);
      } finally {
        await app.close();
      }
    },
  );
}
