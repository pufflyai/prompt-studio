import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStartupTasks } from "../../startup";
import { createTestApp } from "../../test-utils/create-test-app";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { enqueueCatalogExtensions } from "./catalog-installation";
import { writeExtension } from "./default-extensions-test-fixtures";
import { listProjectExtensionInventory } from "./project-extension-inventory";

// Sources are shared by the host; only the requesting project chooses to enable them.
test("new projects reuse installed tools without inheriting another project's choices", async () => {
  const root = await mkdtemp(join(tmpdir(), "onboarding-project-choices-"));
  const previous = { home: process.env.PSTDIO_HOME, defaults: process.env.PSTDIO_DEFAULT_EXTENSIONS };
  process.env.PSTDIO_HOME = join(root, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([
    "pstdio-base-themes",
    { source: join(root, "home/extensions/pstdio-skills"), installName: "pstdio-skills", skipInstall: true },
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
    writeExtension(join(root, "home/extensions", name === "pstdio-planner" ? "planning-alias" : name), name);
  }
  let handle: Awaited<ReturnType<typeof createTestApp>> | undefined;
  try {
    handle = await createTestApp({ databasePath: ":memory:", storageRoot: join(root, "storage") });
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
    if (previous.home === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previous.home;
    if (previous.defaults === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
    else process.env.PSTDIO_DEFAULT_EXTENSIONS = previous.defaults;
    await rm(root, { recursive: true, force: true });
  }
});
