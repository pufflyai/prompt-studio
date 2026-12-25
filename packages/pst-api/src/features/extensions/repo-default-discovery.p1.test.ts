import { expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createExtensionService } from "../../services/extension-service";
import { testExtensionServices } from "../../services/extension-services.test-fixture";
import { writeExtension } from "./default-extensions-test-fixtures";
import { hashExtensionSource, loadExtensionSource } from "./extension-runtime";
import { syncRepoExtensionsForProject } from "./repo-extensions";

testExtensionServices(
  "repo discovery uses only the unchanged default validated for this install",
  async (deps, repoPath) => {
    const { extensionApiMode, installedExtensionSourcesService, projectService } = deps;
    const extensionService = createExtensionService(deps);
    const targetPath = join(repoPath, ".pstdio", "extensions", "starter");
    writeExtension(targetPath, "starter", "repo", `^${extensionApiMode.apiVersion}`);
    const loaded = await loadExtensionSource(targetPath, { accepted: true, extensionApiMode });
    const revision = loaded.preparedRevision!;
    const sourceHash = hashExtensionSource(targetPath);
    const imports: string[] = [];
    const discover = async (name: string, preparedRevision = revision) => {
      const { id: projectId } = await projectService.create({ name });
      const result = await syncRepoExtensionsForProject({
        extensionApiMode,
        extensionService,
        installedExtensionSourcesService,
        repoPath,
        projectId,
        installedDefaults: new Map([[targetPath, { ...loaded, sourceHash, preparedRevision }]]),
        loadExtension: async (path, options) => {
          imports.push(name);
          return loadExtensionSource(path, options);
        },
      });
      expect(result.enabled).toEqual(["starter"]);
      const [instance] = await extensionService.listProjectExtensionInstances(projectId);
      expect(instance!.installedSource.manifest_json).toEqual(loaded.manifest);
    };
    await discover("fresh");
    expect(imports).toEqual([]);
    await discover("replaced", { ...revision, id: "superseded" });
    writeFileSync(join(targetPath, "extra.txt"), "edited after installation");
    await discover("edited");
    expect(imports).toEqual(["replaced", "edited"]);
  },
);
