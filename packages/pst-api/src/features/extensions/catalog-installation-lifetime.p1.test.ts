import { expect } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { testProjectHome } from "../../test-utils/test-project-home";
import { setupProjectExtensions } from "../projects/project-extension-setup";
import { enqueueCatalogExtensions } from "./catalog-installation";
import { writeExtension } from "./default-extensions-test-fixtures";
import { runWithSelectedRuntimeSnapshot } from "./project-runtime-execution";

testProjectHome(
  "catalog installation provisions the selected tool while its caller retains an older runtime",
  async ({ open, root, home, mode }) => {
    if (mode.storage === "records") openSqliteDatabase({ home, experimental: true }).close();
    const tool = join(root, "home/extensions/tool-alias");
    writeExtension(tool, "tool", undefined, `^${mode.apiVersion}`);
    await writeFile(
      join(tool, "extension.ts"),
      `export default { hooks: [{ id: "provision", ref: { kind: "hook", id: "provision" }, event: { extensionId: "pstdio", kind: "event", id: "workspace.provision" }, async run(ctx) { await ctx.workspaceFiles.writeText("selected-tool.txt", ctx.project.id); } }] };`,
    );
    const handle = await open();
    try {
      const { deps } = handle;
      const project = await deps.projectService.create({ name: "Selection caller" });
      const folder = join(root, "project");
      await mkdir(folder);
      await deps.workspaceService.ensureDefault({ project_id: project.id, root_path: folder, name: "Project folder" });
      await setupProjectExtensions(deps, project.id, false);
      const sourcePath = join(root, "caller");
      writeExtension(sourcePath, "caller", undefined, `^${mode.apiVersion}`);
      if (mode.storage === "records") {
        await writeFile(
          join(sourcePath, "extension.ts"),
          'export default {storage:{kinds:{item:{indexes:[{orderBy:["title"]}]}}}};',
        );
      }
      await deps.extensionService.enableInstalledSourceForProject({
        projectId: project.id,
        installName: "caller",
        extensionId: "pstdio.caller",
        name: "caller",
        displayName: "Caller",
        sourcePath,
        manifest: {},
      });
      const caller = await deps.extensionRuntimeCatalog.get(project.id);
      const records = deps.recordsService?.forOwner({ projectId: project.id, ownerId: "pstdio.caller" });
      if (mode.storage === "records") {
        await records!.commit({
          operationId: "seed",
          edits: [{ id: "one", kind: "item", replace: { title: "Carried" } }],
        });
      }
      expect(caller.runtime.hooks).toHaveLength(0);

      // Keep the selecting command's lease alive until background provisioning finishes.
      await runWithSelectedRuntimeSnapshot(caller, async () => {
        await enqueueCatalogExtensions(deps.extensionInstallations, ["pstdio.tool"], project.id);
        const job = deps.extensionInstallations.list().find((entry) => entry.projectId === project.id)!;
        await deps.extensionInstallations.wait(job.id);
        expect(await readFile(join(folder, "selected-tool.txt"), "utf8")).toBe(project.id);
        if (mode.storage === "records") {
          const page = await records!.query({ kind: "item", orderBy: "title", limit: 10 });
          expect(page.rows.map((row) => row.id)).toEqual(["one"]);
        }
      });
    } finally {
      await handle.close();
    }
  },
);
