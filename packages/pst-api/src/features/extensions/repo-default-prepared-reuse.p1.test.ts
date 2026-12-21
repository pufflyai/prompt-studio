import { expect } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readAcceptedRevision } from "pst-extensions";
import { testProjectHome } from "../../test-utils/test-project-home";
import { writeExtension } from "./default-extensions-test-fixtures";

testProjectHome(
  "project setup adopts the frontend output its repo default already validated",
  async ({ root: temp, home, open, mode }) => {
    const root = realpathSync(temp);
    const repo = join(root, "project");
    const source = join(root, "source");
    mkdirSync(repo);
    writeExtension(source, "prepared-repo", "repo", `^${mode.apiVersion}`);
    writeFileSync(
      join(source, "extension.ts"),
      `export default { views: [{ id: "page", ref: { kind: "view", id: "page" }, title: "Prepared repo", body: { kind: "webview", entry: { kind: "package-asset", path: "./view.ts", baseUrl: import.meta.url } } }] };`,
    );
    writeFileSync(join(source, "view.ts"), 'document.body.textContent = "Prepared repo view";');
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([
      { source, installName: "prepared-repo", skipInstall: true },
    ]);
    // Disable subsequent builds to expose any loss of the validated install output.
    const app = await open({ buildWebviews: false });
    try {
      const response = await app.app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Prepared repo",
          initial_workspace: { provider_id: "pstdio.root", params: { path: repo } },
        }),
      });
      expect(response.status).toBe(201);
      const project = (await response.json()) as { id: string };
      expect((await app.deps.workspaceService.getDefault(project.id))?.setup_error).toBeNull();
      const artifacts = join(home, "cache", "prepared-webviews");
      const outputs = readdirSync(artifacts)
        .map((id) => ({ id, module: join(artifacts, id, "dist", "module.js") }))
        .filter((output) => existsSync(output.module));
      expect(outputs).toHaveLength(1);
      expect(readFileSync(outputs[0]!.module, "utf8")).toContain("Prepared repo view");
      const target = join(repo, ".pstdio", "extensions", "prepared-repo");
      const accepted = await readAcceptedRevision(target, mode);
      expect(accepted).not.toBeNull();
      expect(accepted?.webviews?.["pstdio.prepared-repo.view.page"]?.id).toBe(outputs[0]!.id);
      const sources = await app.deps.extensionService.listProjectExtensionInstances(project.id);
      expect(sources).toContainEqual(
        expect.objectContaining({
          installedSource: expect.objectContaining({ source_path: target }),
          instance: expect.objectContaining({ enabled: true }),
        }),
      );
    } finally {
      await app.close();
    }
  },
);
