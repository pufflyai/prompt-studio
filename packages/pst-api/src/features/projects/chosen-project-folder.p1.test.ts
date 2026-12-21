import { expect } from "bun:test";
import { mkdir, readdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { expectRejection } from "../../test-utils/expect-rejection";
import { testProjectHome } from "../../test-utils/test-project-home";
import { prepareChosenProjectFolder } from "./chosen-project-folder";
import { openProject } from "./open-project";

testProjectHome(
  "without a git remote, the chosen folder starts empty; an existing folder is refused",
  async ({ root: directory, open }) => {
    const root = await realpath(directory);
    const app = await open();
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
    }
  },
);
