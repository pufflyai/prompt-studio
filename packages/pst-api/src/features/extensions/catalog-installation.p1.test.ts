import { expect } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { testProjectHome } from "../../test-utils/test-project-home";
import { setupProjectExtensions } from "../projects/project-extension-setup";
import { writeExtension } from "./default-extensions-test-fixtures";
import { syncRepoExtensionsForProjectFolder } from "./repo-extensions";

for (const { publisher, repoScoped = false } of [
  { publisher: "pstdio" },
  { publisher: "alice" },
  { publisher: "alice", repoScoped: true },
]) {
  testProjectHome(
    `public selection resolves ${publisher}.tool by full ID in the ${repoScoped ? "repository" : "user home"}`,
    async ({ open, root, home, mode }) => {
      if (mode.storage === "records") openSqliteDatabase({ home, experimental: true }).close();
      const tool = join(root, repoScoped ? "repo/.pstdio/extensions/tool-alias" : "home/extensions/tool-alias");
      writeExtension(tool, "tool", undefined, `^${mode.apiVersion}`);
      const manifestPath = join(tool, "package.json");
      await writeFile(manifestPath, JSON.stringify({ ...JSON.parse(await readFile(manifestPath, "utf8")), publisher }));
      await writeFile(
        join(tool, "extension.ts"),
        `export default { hooks: [{ id: "provision", ref: { kind: "hook", id: "provision" }, event: { extensionId: "pstdio", kind: "event", id: "workspace.provision" }, async run(ctx) { await ctx.workspaceFiles.writeText("selected-tool.txt", ctx.project.id); } }] };`,
      );
      const caller = join(root, "caller");
      writeExtension(caller, "caller", undefined, `^${mode.apiVersion}`);
      await writeFile(
        join(caller, "extension.ts"),
        `export default { commands: [{ id: "select", ref: { kind: "command", id: "select" }, title: "Select tool", async run(ctx) { await ctx.extensions.install(["${publisher}.tool"]); return ctx.extensions.list(); } }] };`,
      );
      const handle = await open();
      try {
        const { app, deps } = handle;
        const project = await deps.projectService.create({ name: "Selected" });
        const peer = await deps.projectService.create({ name: "Other" });
        const projectFolder = repoScoped ? join(root, "repo") : join(root, project.id);
        for (const current of [project, peer]) {
          const path = current.id === project.id ? projectFolder : join(root, current.id);
          await mkdir(path, { recursive: true });
          await deps.workspaceService.ensureDefault({
            project_id: current.id,
            root_path: path,
            name: "Project folder",
          });
          await setupProjectExtensions(deps, current.id, false);
          // This fixture creates workspaces directly. Complete repository discovery just as project setup does.
          if (repoScoped) await syncRepoExtensionsForProjectFolder({ ...deps, projectId: current.id });
        }
        await deps.extensionService.enableInstalledSourceForProject({
          projectId: project.id,
          installName: "caller",
          extensionId: "pstdio.caller",
          name: "caller",
          displayName: "Caller",
          sourcePath: caller,
          manifest: {},
        });
        const selected = await app.request(
          `/v1/projects/${project.id}/extensions/commands/pstdio.caller.command.select/execute`,
          { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ params: {} }) },
        );
        expect(selected.status).toBe(200);
        const response = await selected.json();
        expect(response.outcome.ok).toBe(true);
        const job = deps.extensionInstallations
          .list()
          .find((job) => job.installName === `${publisher}.tool` && job.projectId === project.id)!;
        await deps.extensionInstallations.wait(job.id);
        expect(await readFile(join(projectFolder, "selected-tool.txt"), "utf8")).toBe(project.id);
        expect(await Bun.file(join(root, peer.id, "selected-tool.txt")).exists()).toBe(false);
        expect(
          (await deps.extensionService.listProjectExtensionInstances(peer.id)).find(
            ({ installedSource }) => installedSource.extension_id === `${publisher}.tool`,
          )?.instance.enabled ?? false,
        ).toBe(false);
      } finally {
        await handle.close();
      }
    },
  );
}
