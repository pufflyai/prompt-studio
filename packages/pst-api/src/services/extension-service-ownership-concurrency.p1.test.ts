import { expect } from "bun:test";
import { createExtensionService } from "./extension-service";
import { testExtensionServices } from "./extension-services.test-fixture";

const fontEditorSource = (sourcePath: string) => ({
  displayName: "Font Editor",
  extensionId: "pstdio.font-editor",
  installName: "font-editor",
  manifest: {},
  name: "font-editor",
  sourceKind: "local_path" as const,
  sourcePath,
});

testExtensionServices("concurrent ownership claims leave one provider enabled", async (deps) => {
  const { extensionInstancesService, projectService } = deps;
  const service = createExtensionService({ ...deps, sourceExists: () => true });
  const project = await projectService.create({ name: "Extension Project" });
  const first = await service.syncInstalledSourceForProject({
    projectId: project.id,
    ...fontEditorSource("/repo-one/.pstdio/extensions/font-editor"),
  });
  const second = await service.syncInstalledSourceForProject({
    projectId: project.id,
    ...fontEditorSource("/repo-two/.pstdio/extensions/font-editor"),
  });

  let enabledUpdateCount = 0;
  let releaseEnabledUpdates = () => {};
  const enabledUpdatesFinished = new Promise<void>((resolve) => {
    releaseEnabledUpdates = resolve;
  });
  let snapshotCount = 0;
  let releaseSnapshots = () => {};
  const snapshotsFinished = new Promise<void>((resolve) => {
    releaseSnapshots = resolve;
  });
  const concurrentService = createExtensionService({
    ...deps,
    extensionInstancesService: {
      ...extensionInstancesService,
      update: async (id, patch) => {
        const updated = await extensionInstancesService.update(id, patch);
        if (patch.enabled !== true) return updated;

        enabledUpdateCount += 1;
        if (enabledUpdateCount === 2) releaseEnabledUpdates();
        await enabledUpdatesFinished;
        return updated;
      },
      list: async (...args: Parameters<typeof extensionInstancesService.list>) => {
        const instances = await extensionInstancesService.list(...args);
        snapshotCount += 1;
        if (snapshotCount === 2) releaseSnapshots();
        await snapshotsFinished;
        return instances;
      },
    },
  });

  await Promise.all([
    concurrentService.setProjectExtensionEnabled(first!.instance.id, true),
    concurrentService.setProjectExtensionEnabled(second!.instance.id, true),
  ]);

  const enabled = await service.listEnabledSourcesForProject(project.id);
  expect(enabled).toHaveLength(1);
});
