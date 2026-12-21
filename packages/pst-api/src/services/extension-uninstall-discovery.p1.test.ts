import { expect } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createExtensionService } from "./extension-service";
import { testExtensionServices } from "./extension-services.test-fixture";

for (const phase of ["before registration", "during registration"]) {
  testExtensionServices(`uninstall wins over discovery ${phase}`, async (deps, root) => {
    const sourcePath = join(root, ".pstdio", "extensions", "planner");
    mkdirSync(sourcePath, { recursive: true });
    const { projectService, installedExtensionSourcesService: sources, extensionInstancesService: instances } = deps;
    const readSource = sources.getBySourcePath;
    const discoveryRead = Promise.withResolvers<void>();
    const releaseDiscovery = Promise.withResolvers<void>();
    let pauseDiscovery = false;
    sources.getBySourcePath = async (path) => {
      const source = await readSource(path);
      if (pauseDiscovery) {
        pauseDiscovery = false;
        discoveryRead.resolve();
        await releaseDiscovery.promise;
      }
      return source;
    };
    const service = createExtensionService(deps);
    const project = await projectService.create({ name: "Discovery race" });
    const snapshot = {
      projectId: project.id,
      installName: "planner",
      extensionId: "pstdio.planner",
      name: "planner",
      displayName: "Planner",
      manifest: {},
      sourcePath,
    };
    const enabled = await service.enableInstalledSourceForProject(snapshot);
    const uninstall = () =>
      service.uninstallProjectExtension({
        projectId: project.id,
        instanceId: enabled.instance.id,
        deleteUserData: true,
      });
    if (phase === "during registration") {
      pauseDiscovery = true;
      const discovery = service.syncInstalledSourceForProject(snapshot);
      await discoveryRead.promise;
      const removal = uninstall();
      // Give uninstall a turn while discovery still holds its source snapshot.
      await Bun.sleep(0);
      releaseDiscovery.resolve();
      await Promise.all([discovery, removal]);
    } else {
      await uninstall();
      await service.syncInstalledSourceForProject(snapshot);
    }

    expect(await sources.getBySourcePath(sourcePath)).toBeNull();
    expect(await instances.list({ scope_id: project.id, scope_type: "project" })).toEqual([]);
  });
}
