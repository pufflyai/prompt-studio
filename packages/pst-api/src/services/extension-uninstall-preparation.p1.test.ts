import { expect } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configureExtensionPreparationWorker, stopExtensionPreparation } from "pst-extensions";
import { configureAppPreparation } from "../features/extensions/extension-preparation";
import { expectRejection } from "../test-utils/expect-rejection";
import { createExtensionService } from "./extension-service";
import { testExtensionServices } from "./extension-services.test-fixture";

testExtensionServices(
  "unavailable preparation leaves an installed tool and its enabled registration intact",
  async (deps, root) => {
    const { projectService, installedExtensionSourcesService: sources, extensionInstancesService: instances } = deps;
    const sourcePath = join(root, ".pstdio/extensions/tool");
    mkdirSync(sourcePath, { recursive: true });
    writeFileSync(join(sourcePath, "extension.ts"), "export const installed = true;");
    const service = createExtensionService(deps);
    try {
      const project = await projectService.create({ name: "Preparation failure" });
      const enabled = await service.enableInstalledSourceForProject({
        projectId: project.id,
        installName: "tool",
        extensionId: "example.tool",
        name: "tool",
        displayName: "Tool",
        manifest: {},
        sourcePath,
      });
      await stopExtensionPreparation();
      configureExtensionPreparationWorker(() => {
        throw new Error("Worker unavailable");
      });
      await expectRejection(
        service.uninstallProjectExtension({ projectId: project.id, instanceId: enabled.instance.id }),
      ).toThrow("Worker unavailable");
      expect(existsSync(join(sourcePath, "extension.ts"))).toBe(true);
      expect(await sources.getBySourcePath(sourcePath)).not.toBeNull();
      expect(await instances.get(enabled.instance.id)).toMatchObject({ enabled: true });
    } finally {
      await stopExtensionPreparation();
      configureAppPreparation();
    }
  },
);
