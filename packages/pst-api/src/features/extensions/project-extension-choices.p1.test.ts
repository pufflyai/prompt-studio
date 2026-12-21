import { expect } from "bun:test";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { runStartupTasks } from "../../startup";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { testProjectHome } from "../../test-utils/test-project-home";
import { enqueueCatalogExtensions } from "./catalog-installation";
import { writeExtension } from "./default-extensions-test-fixtures";
import { listProjectExtensionInventory } from "./project-extension-inventory";

// Sources are shared by the host; only the requesting project chooses to enable them.
testProjectHome(
  "new projects reuse installed tools without inheriting another project's choices",
  async ({ mode, open, home }) => {
    if (mode.storage === "records") openSqliteDatabase({ home, experimental: true }).close();
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([
      "pstdio-base-themes",
      { source: join(home, "extensions/pstdio-skills"), installName: "pstdio-skills", skipInstall: true },
    ]);
    for (const name of [
      "pstdio-base-themes",
      "pstdio-skills",
      "pstdio-planner",
      "pstdio-notes",
      "pstdio-artifacts",
      "pstdio-terminal",
      "harness-codex",
    ]) {
      writeExtension(
        join(home, "extensions", name === "pstdio-planner" ? "planning-alias" : name),
        name,
        undefined,
        `^${mode.apiVersion}`,
      );
    }
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    try {
      handle = await open();
      const app = handle.app;
      const create = async (name: string) => {
        const response = await app.request("/v1/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(folderProjectInput({ name })),
        });
        expect(response.status).toBe(201);
        return (await response.json()).id as string;
      };
      const first = await create("Coding");
      const second = await create("Empty");
      const enabled = async (projectId: string) =>
        (await handle!.deps.extensionService.listProjectExtensionInstances(projectId))
          .filter(({ instance }) => instance.enabled)
          .map(({ installedSource }) => installedSource.extension_id)
          .sort();
      const foundation = ["pstdio.base-themes", "pstdio.skills"];
      expect(await enabled(first)).toEqual(foundation);
      expect(await enabled(second)).toEqual(foundation);
      const info = await listProjectExtensionInventory(handle.deps, first);
      expect(info.extensions.map((entry) => entry.extensionId)).toEqual(
        expect.arrayContaining(["pstdio.harness-codex", "pstdio.planner", "pstdio.pstdio-terminal"]),
      );
      const choose = async (projectId: string, names: string[]) => {
        await enqueueCatalogExtensions(handle!.deps.extensionInstallations, names, projectId);
        await Promise.all(
          handle!.deps.extensionInstallations
            .list()
            .filter((job) => job.projectId === projectId)
            .map((job) => handle!.deps.extensionInstallations.wait(job.id)),
        );
      };
      await choose(first, ["pstdio.harness-codex", "pstdio.pstdio-terminal"]);
      const coding = ["pstdio.harness-codex", "pstdio.pstdio-terminal", ...foundation].sort();
      expect(await enabled(first)).toEqual(coding);
      expect(await enabled(second)).toEqual(foundation);
      await choose(first, []);
      expect(await enabled(first)).toEqual(coding);
      await choose(second, ["pstdio.planner", "pstdio.notes"]);
      const planning = ["pstdio.base-themes", "pstdio.notes", "pstdio.planner", "pstdio.skills"];
      expect(await enabled(second)).toEqual(planning);
      expect(await enabled(first)).toEqual(coding);

      const background: Promise<void>[] = [];
      await runStartupTasks(handle.deps, undefined, { onBackgroundTask: (task) => background.push(task) });
      await Promise.all(background);
      expect(await enabled(second)).toEqual(planning);
      expect(await enabled(first)).toEqual(coding);
    } finally {
      await handle?.close();
    }
  },
);
