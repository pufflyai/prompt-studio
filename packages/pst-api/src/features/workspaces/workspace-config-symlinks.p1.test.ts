import { expect, test } from "bun:test";
import { mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expectRejection } from "../../test-utils/expect-rejection";
import { describeProjectApp } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { ensureWorkspaceConfig, removeWorkspaceConfig } from "./workspace-config";

describeProjectApp("workspace config paths", (setup) => {
  let host: EndpointApp;
  let root: string;
  setup(async (handle, base) => {
    host = handle;
    root = await realpath(base);
  });
  test.each([
    "directory",
    "config.json",
    ".gitignore",
  ])("setup rejects a symlinked metadata %s and preserves its target", async (entry) => {
    const folder = join(root, entry, "project");
    const outside = join(root, entry, "outside");
    await mkdir(join(folder, ".pstdio"), { recursive: true });
    await mkdir(outside, { recursive: true });
    const project = await host.deps.projectService.create({ name: entry });
    // Keep this folder unmounted until setup so the workspace-created hook
    // cannot recreate metadata while the fixture prepares the directory.
    const workspace = await host.deps.workspaceService.ensureDefault({
      project_id: project.id,
      name: "Project folder",
    });
    const config = JSON.stringify({ project_id: project.id, extra: "preserve" });
    await writeFile(join(outside, "config.json"), config);
    await writeFile(join(outside, ".gitignore"), "user-content\n");
    if (entry === "directory") {
      await rm(join(folder, ".pstdio"), { recursive: true });
      await symlink(outside, join(folder, ".pstdio"), "junction");
    } else {
      await symlink(join(outside, entry), join(folder, ".pstdio", entry), "file");
    }

    await expectRejection(ensureWorkspaceConfig(folder, folder, workspace.id, project.id, host.deps)).toThrow(
      "symlink",
    );
    expect(await readFile(join(outside, "config.json"), "utf8")).toBe(config);
    expect(await readFile(join(outside, ".gitignore"), "utf8")).toBe("user-content\n");
    await removeWorkspaceConfig(folder, project.id, workspace.id);
    expect(await readFile(join(outside, "config.json"), "utf8")).toBe(config);
    expect(await readFile(join(outside, ".gitignore"), "utf8")).toBe("user-content\n");
  });
});
