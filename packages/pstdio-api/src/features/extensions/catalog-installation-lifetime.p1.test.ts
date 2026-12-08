import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestApp } from "../../test-utils/create-test-app";
import { setupProjectExtensions } from "../projects/project-extension-setup";
import { enqueueCatalogExtensions } from "./catalog-installation";
import { writeExtension } from "./default-extensions-test-fixtures";
import { runWithSelectedRuntimeSnapshot } from "./project-runtime-execution";

test("catalog installation provisions the selected tool while its caller retains an older runtime", async () => {
  const root = await mkdtemp(join(tmpdir(), "catalog-installation-lifetime-"));
  const previous = {
    PSTDIO_HOME: process.env.PSTDIO_HOME,
    PSTDIO_DEFAULT_EXTENSIONS: process.env.PSTDIO_DEFAULT_EXTENSIONS,
    PSTDIO_EXTENSION_CATALOG: process.env.PSTDIO_EXTENSION_CATALOG,
  };
  process.env.PSTDIO_HOME = join(root, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  process.env.PSTDIO_EXTENSION_CATALOG = join(root, "catalog.json");
  const tool = join(root, "home/extensions/tool-alias");
  writeExtension(tool, "tool");
  await writeFile(
    join(tool, "extension.ts"),
    `export default { hooks: [{ id: "provision", ref: { kind: "hook", id: "provision" }, event: { extensionId: "pstdio", kind: "event", id: "workspace.provision" }, async run(ctx) { await ctx.workspaceFiles.writeText("selected-tool.txt", ctx.project.id); } }] };`,
  );
  await writeFile(
    process.env.PSTDIO_EXTENSION_CATALOG,
    JSON.stringify({
      version: 1,
      extensions: [
        {
          installName: "tool",
          extensionId: "pstdio.tool",
          displayName: "Tool",
          description: "Tool",
          default: false,
          origin: { kind: "git", url: "https://example.com/repo.git", path: "extensions/tool", ref: "main" },
        },
      ],
    }),
  );
  const handle = await createTestApp({ databasePath: ":memory:", storageRoot: join(root, "storage") });
  try {
    const { deps } = handle;
    const project = await deps.projectService.create({ name: "Selection caller" });
    const folder = join(root, "project");
    await mkdir(folder);
    await deps.workspaceService.ensureDefault({ project_id: project.id, root_path: folder, name: "Project folder" });
    await setupProjectExtensions(deps, project.id, false);
    const caller = await deps.extensionRuntimeCatalog.get(project.id);
    expect(caller.runtime.hooks).toHaveLength(0);

    // Keep the selecting command's lease alive until background provisioning finishes.
    await runWithSelectedRuntimeSnapshot(caller, async () => {
      await enqueueCatalogExtensions(deps.extensionInstallations, ["tool"], project.id);
      const job = deps.extensionInstallations.list().find((entry) => entry.projectId === project.id)!;
      await deps.extensionInstallations.wait(job.id);
      expect(await readFile(join(folder, "selected-tool.txt"), "utf8")).toBe(project.id);
    });
  } finally {
    await handle.close();
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(root, { recursive: true, force: true });
  }
});
