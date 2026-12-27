import { expect } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { expectRejection } from "../../test-utils/expect-rejection";
import { testProjectHome } from "../../test-utils/test-project-home";
import { setupProjectExtensions } from "../projects/project-extension-setup";
import { writeExtension } from "./default-extensions-test-fixtures";

testProjectHome(
  "Onboarding reuses enabled tools, excludes retired members and leaves private harnesses disabled",
  async ({ root, mode, open, home }) => {
    if (mode.storage === "records") openSqliteDatabase({ home, experimental: true }).close();
    const names = ["planner", "skills", "harness-codex"];
    for (const name of [...names, "pstdio-skill-browser"])
      writeExtension(join(home, "extensions", name), name, undefined, `^${mode.apiVersion}`);
    const packPath = join(home, "extensions/code");
    writeExtension(packPath, "code", undefined, `^${mode.apiVersion}`);
    const packagePath = join(packPath, "package.json");
    await writeFile(
      packagePath,
      JSON.stringify({
        ...(await Bun.file(packagePath).json()),
        extensionPack: ["pstdio.planner", "pstdio.pstdio-skill-browser", "pstdio.artifacts"],
      }),
    );
    const handle = await open();
    try {
      const { app, deps } = handle;
      const project = await deps.projectService.create({ name: "Coding" });
      const folder = join(root, "project");
      await mkdir(folder);
      await deps.workspaceService.ensureDefault({ project_id: project.id, root_path: folder, name: "Project folder" });
      await setupProjectExtensions(deps, project.id, false);
      for (const { installedSource, instance } of await deps.extensionService.listProjectExtensionInstances(
        project.id,
      )) {
        if (["pstdio.skill-browser", "pstdio.planner", "pstdio.code"].includes(installedSource.extension_id))
          await deps.extensionService.setProjectExtensionEnabled(instance.id, true);
      }
      const sourcePath = join(import.meta.dir, "../../../../../extensions/pstdio-onboarding");
      await deps.extensionService.enableInstalledSourceForProject({
        projectId: project.id,
        installName: "onboarding",
        extensionId: "pstdio.onboarding",
        name: "onboarding",
        displayName: "Onboarding",
        sourcePath,
        manifest: {},
      });
      const request = (command: string, params = {}) =>
        app.request(`/v1/projects/${project.id}/extensions/commands/pstdio.onboarding.command.${command}/execute`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ params }),
        });
      if (mode.storage === "legacy") {
        const { runtime } = await deps.extensionRuntimeCatalog.get(project.id);
        expect(runtime.diagnostics).toContainEqual(
          expect.objectContaining({
            extensionId: "pstdio.onboarding",
            code: "invalid_contribution_collection",
            severity: "error",
            metadata: { key: "storage" },
          }),
        );
        expect((await request("read")).status).toBe(404);
        expect(deps.extensionInstallations.list()).toEqual([]);
        return;
      }
      const execute = async (command: string, params = {}) => {
        const response = await request(command, params);
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body.outcome.ok, JSON.stringify(body.outcome)).toBe(true);
        return body.outcome.value;
      };
      await execute("update", { request: { step: "harnesses", harnesses: ["codex"] } });
      const [harness] = deps.extensionInstallations.list();
      expect(harness?.extensionId).toBe("pstdio.harness-codex");
      await expectRejection(deps.extensionInstallations.wait(harness!.id)).toThrow("Choose a source");
      expect((await execute("read")).info.packs.coding).toEqual(["pstdio.planner"]);
      expect(await execute("update", { request: { step: "complete", workAreas: ["coding"] } })).toMatchObject({
        completed: true,
        workAreas: ["coding"],
      });
      const jobs = deps.extensionInstallations.list().filter((job) => job.projectId === project.id);
      expect(jobs.map((job) => job.installName)).toEqual(["pstdio.harness-codex", "pstdio.code"]);
      await deps.extensionInstallations.wait(jobs[1]!.id);
      const enabled = (await deps.extensionService.listProjectExtensionInstances(project.id))
        .filter(({ instance }) => instance.enabled)
        .map(({ installedSource }) => installedSource.extension_id);
      expect(enabled).not.toContain("pstdio.harness-codex");
      expect(enabled).toContain("pstdio.planner");
      expect(enabled).toContain("pstdio.skill-browser");
      expect(enabled).not.toContain("pstdio.artifacts");
      expect(await execute("preferences")).toMatchObject({ completed: true, workAreas: ["coding"] });
    } finally {
      await handle.close();
    }
  },
);
