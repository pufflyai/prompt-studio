import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestApp } from "../../test-utils/create-test-app";
import { expectRejection } from "../../test-utils/expect-rejection";
import { prepareChosenProjectFolder } from "./chosen-project-folder";
import { openProject } from "./open-project";

test("without a git remote, the chosen folder starts empty; an existing folder is refused", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "chosen-empty-folder-")));
  const app = await createTestApp();
  try {
    const project = await app.deps.projectService.create({ name: "No remote" });
    await app.deps.workspaceService.ensureDefault({ project_id: project.id, name: "Project folder" });

    const existing = join(root, "existing");
    await mkdir(existing);
    await expectRejection(prepareChosenProjectFolder(app.deps, project.id, existing)).toThrow(
      "This folder already exists. Choose a new folder.",
    );
    expect((await app.deps.workspaceService.getDefault(project.id))?.root_path ?? null).toBeNull();

    // The parent of the chosen folder does not exist yet, as with a first `~/Projects/<name>`.
    const chosen = join(root, "new", "project");
    await prepareChosenProjectFolder(app.deps, project.id, chosen);
    expect((await app.deps.workspaceService.getDefault(project.id))?.root_path).toBe(chosen);
    expect((await readdir(chosen)).filter((name) => name !== ".pstdio")).toEqual([]);
    // Opening keeps the chosen folder instead of creating a managed one.
    expect((await openProject(app.deps, project.id)).root_path).toBe(chosen);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
