import { expect, spyOn } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as domain from "./app-domain-services";
import * as extensions from "./app-extension-services";
import { writeExtension } from "./features/extensions/default-extensions-test-fixtures";
import { testProjectHome } from "./test-utils/test-project-home";

testProjectHome(
  "restored catalog work completes after deferred app dependencies are ready",
  async ({ open, home, storageRoot, mode }) => {
    const source = join(home, "extensions", "pstdio-base-themes");
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    const release = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    const createSettings = domain.createAppSettingsService;
    const wire = extensions.wireAppExtensionServices;
    let services: Awaited<ReturnType<typeof wire>> | undefined;
    let settingsSpy: ReturnType<typeof spyOn> | undefined;
    let wiringSpy: ReturnType<typeof spyOn> | undefined;
    let opening: ReturnType<typeof open> | undefined;
    const id = "restored-catalog";
    try {
      handle = await open();
      writeExtension(source, "pstdio-base-themes", undefined, `^${mode.apiVersion}`);
      const project = await handle.deps.projectService.create({ name: "Recovered project" });
      await handle.deps.extensionService.enableInstalledSourceForProject({
        projectId: project.id,
        installName: "pstdio-base-themes",
        extensionId: "pstdio.base-themes",
        displayName: "Themes",
        name: "pstdio-base-themes",
        sourcePath: source,
        manifest: {},
      });
      await handle.close();
      handle = undefined;
      await writeFile(
        join(storageRoot, "extension-installations.json"),
        JSON.stringify([
          {
            id,
            installName: "pstdio-base-themes",
            displayName: "Themes",
            projectId: project.id,
            extensionId: "pstdio.base-themes",
            status: "queued",
            queuedAt: new Date().toISOString(),
          },
        ]),
      );
      // Legacy settings open after extension wiring. SQLite settings are already
      // open at that point, so hold the return of the wired services instead.
      if (mode.storage === "legacy")
        settingsSpy = spyOn(domain, "createAppSettingsService").mockImplementation(async (input) => {
          entered.resolve();
          await release.promise;
          return createSettings(input);
        });
      wiringSpy = spyOn(extensions, "wireAppExtensionServices").mockImplementation(async (input) => {
        services = await wire(input);
        if (mode.storage === "records") {
          entered.resolve();
          await release.promise;
        }
        return services;
      });
      opening = open();
      await entered.promise;
      // Recovery waits for the remaining app dependencies instead of running against a partial host.
      await Bun.sleep(20);
      expect(services?.extensionInstallations.list()).toMatchObject([
        { id, installName: "pstdio.base-themes", status: "queued" },
      ]);
      release.resolve();
      handle = await opening;
      await handle.deps.extensionInstallations.wait(id);
      expect(handle.deps.extensionInstallations.list()).toContainEqual(
        expect.objectContaining({ id, status: "completed" }),
      );
      expect((await handle.deps.extensionService.listProjectExtensionInstances(project.id))[0]?.instance.enabled).toBe(
        true,
      );
    } finally {
      release.resolve();
      if (!handle && opening) handle = await opening.catch(() => undefined);
      await handle?.close();
      settingsSpy?.mockRestore();
      wiringSpy?.mockRestore();
    }
  },
);
