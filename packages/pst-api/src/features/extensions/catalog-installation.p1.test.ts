import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestApp } from "../../test-utils/create-test-app";
import { setupProjectExtensions } from "../projects/project-extension-setup";
import { writeExtension } from "./default-extensions-test-fixtures";
import { syncRepoExtensionsForProjectFolder } from "./repo-extensions";

test.each([
  { publisher: "pstdio" },
  { publisher: "alice" },
  { publisher: "alice", repoScoped: true },
])("public selection resolves installed extensions by full ID across publishers: %j", async ({
  publisher,
  repoScoped = false,
}) => {
  const root = await mkdtemp(join(tmpdir(), "catalog-selection-"));
  const previous = {
    home: process.env.PSTDIO_HOME,
    defaults: process.env.PSTDIO_DEFAULT_EXTENSIONS,
  };
  process.env.PSTDIO_HOME = join(root, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  const tool = join(root, repoScoped ? "repo/.pstdio/extensions/tool-alias" : "home/extensions/tool-alias");
  writeExtension(tool, "tool");
  const manifestPath = join(tool, "package.json");
  await writeFile(manifestPath, JSON.stringify({ ...JSON.parse(await readFile(manifestPath, "utf8")), publisher }));
  await writeFile(
    join(tool, "extension.ts"),
    `export default { hooks: [{ id: "provision", ref: { kind: "hook", id: "provision" }, event: { extensionId: "pstdio", kind: "event", id: "workspace.provision" }, async run(ctx) { await ctx.workspaceFiles.writeText("selected-tool.txt", ctx.project.id); } }] };`,
  );
  const caller = join(root, "caller");
  writeExtension(caller, "caller");
  await writeFile(
    join(caller, "extension.ts"),
    `export default { commands: [{ id: "select", ref: { kind: "command", id: "select" }, title: "Select tool", async run(ctx) { await ctx.extensions.install(["${publisher}.tool"]); return ctx.extensions.list(); } }] };`,
  );
  const handle = await createTestApp({ databasePath: ":memory:", storageRoot: join(root, "storage") });
  try {
    const { app, deps } = handle;
    const project = await deps.projectService.create({ name: "Selected" });
    const peer = await deps.projectService.create({ name: "Other" });
    const projectFolder = repoScoped ? join(root, "repo") : join(root, project.id);
    for (const current of [project, peer]) {
      const path = current.id === project.id ? projectFolder : join(root, current.id);
      await mkdir(path, { recursive: true });
      await deps.workspaceService.ensureDefault({ project_id: current.id, root_path: path, name: "Project folder" });
      await setupProjectExtensions(deps, current.id, false);
    }
    // Project setup above syncs home extensions. Discover the repository source before selection, independently of the watcher.
    if (repoScoped) await syncRepoExtensionsForProjectFolder({ ...deps, projectId: project.id, enable: () => false });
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
    for (const [name, value] of [
      ["PSTDIO_HOME", previous.home],
      ["PSTDIO_DEFAULT_EXTENSIONS", previous.defaults],
    ]) {
      if (value === undefined) delete process.env[name!];
      else process.env[name!] = value;
    }
    await rm(root, { recursive: true, force: true });
  }
});
