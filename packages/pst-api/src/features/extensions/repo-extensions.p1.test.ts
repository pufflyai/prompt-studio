import { describe, expect } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createExtensionService } from "../../services/extension-service";
import { type ExtensionFixtureDeps, testExtensionServices } from "../../services/extension-services.test-fixture";
import { writeExtension as writeSource } from "./default-extensions-test-fixtures";
import { hashExtensionSource, loadExtensionSource } from "./extension-runtime";
import { toProjectExtensionInstance } from "./project-extension-instance";
import { syncRepoExtensionsForProject, syncRepoExtensionsForProjectFolder } from "./repo-extensions";

const repoFixture = (deps: ExtensionFixtureDeps, tempRoot: string) => {
  const { projectService, extensionApiMode, extensionInstancesService, installedExtensionSourcesService } = deps;
  const extensionService = createExtensionService(deps);
  const writeExtension = (path: string, name: string) =>
    writeSource(path, name, undefined, `^${extensionApiMode.apiVersion}`);
  return {
    tempRoot,
    projectService,
    extensionService,
    extensionInstancesService,
    installedExtensionSourcesService,
    writeExtension,
    discovery: { extensionService, installedExtensionSourcesService, extensionApiMode },
  };
};
const testRepo = (name: string, run: (f: ReturnType<typeof repoFixture>) => Promise<void>) =>
  testExtensionServices(name, (deps, root) => run(repoFixture(deps, root)));

testRepo(
  "repo discovery uses only the unchanged default validated for this install",
  async ({ tempRoot, writeExtension, discovery, projectService, extensionService }) => {
    const repoPath = join(tempRoot, "repo");
    const targetPath = join(repoPath, ".pstdio", "extensions", "starter");
    writeExtension(targetPath, "starter");
    const loaded = await loadExtensionSource(targetPath, {
      accepted: true,
      extensionApiMode: discovery.extensionApiMode,
    });
    const revision = loaded.preparedRevision!;
    const sourceHash = hashExtensionSource(targetPath);
    const imports: string[] = [];
    const discover = async (name: string, preparedRevision = revision) => {
      const { id: projectId } = await projectService.create({ name });
      const result = await syncRepoExtensionsForProject({
        ...discovery,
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

describe("syncRepoExtensionsForProject", () => {
  testRepo(
    "discovers repo-local extensions and enables them for a project",
    async ({
      tempRoot,
      projectService,
      extensionInstancesService,
      installedExtensionSourcesService,
      writeExtension,
      discovery,
    }) => {
      const project = await projectService.create({ name: "Repo Extensions" });
      const repoPath = join(tempRoot, "repo");
      const extensionPath = join(repoPath, ".pstdio", "extensions", "worktree-bootstrap");
      writeExtension(extensionPath, "worktree-bootstrap");

      const result = await syncRepoExtensionsForProject({
        ...discovery,
        projectId: project.id,
        repoPath,
      });

      const installed = await installedExtensionSourcesService.getBySourcePath(extensionPath);
      const instances = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });

      expect(result).toMatchObject({ conflicting: [], enabled: ["worktree-bootstrap"], missing: [], skipped: [] });
      expect(installed).toMatchObject({
        install_name: "worktree-bootstrap",
        source_kind: "local_path",
        source_path: extensionPath,
        status: "loaded",
      });
      expect(instances).toHaveLength(1);
      expect(instances[0]?.enabled).toBe(true);
    },
  );

  testRepo(
    "keeps a repo-local extension disabled during later discovery",
    async ({
      tempRoot,
      projectService,
      extensionService,
      extensionInstancesService,
      installedExtensionSourcesService,
      writeExtension,
      discovery,
    }) => {
      const project = await projectService.create({ name: "Disabled Repo Extension" });
      const repoPath = join(tempRoot, "repo");
      const extensionPath = join(repoPath, ".pstdio", "extensions", "worktree-bootstrap");
      writeExtension(extensionPath, "worktree-bootstrap");
      writeFileSync(
        join(extensionPath, "extension.ts"),
        'export default { commands: { hello: { title: "Hello", params: {}, run: () => "hello" } } };\n',
      );

      await syncRepoExtensionsForProject({
        ...discovery,
        projectId: project.id,
        repoPath,
      });
      const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });
      expect(instance).toBeDefined();
      await extensionService.setProjectExtensionEnabled(instance!.id, false);
      const accepted = await installedExtensionSourcesService.getBySourcePath(extensionPath);
      expect(accepted?.manifest_json.commands).toEqual(["hello"]);

      await syncRepoExtensionsForProject({
        ...discovery,
        projectId: project.id,
        repoPath,
      });

      const disabled = await extensionInstancesService.get(instance!.id);
      expect(disabled?.enabled).toBe(false);
      expect((await installedExtensionSourcesService.getBySourcePath(extensionPath))?.manifest_json).toEqual(
        accepted?.manifest_json,
      );
    },
  );

  testRepo(
    "marks removed repo-local folders missing without deleting rows",
    async ({
      tempRoot,
      projectService,
      extensionInstancesService,
      installedExtensionSourcesService,
      writeExtension,
      discovery,
    }) => {
      const project = await projectService.create({ name: "Repo Extensions" });
      const repoPath = join(tempRoot, "repo");
      const extensionPath = join(repoPath, ".pstdio", "extensions", "worktree-bootstrap");
      writeExtension(extensionPath, "worktree-bootstrap");

      await syncRepoExtensionsForProject({
        ...discovery,
        projectId: project.id,
        repoPath,
      });
      const installed = await installedExtensionSourcesService.getBySourcePath(extensionPath);
      const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });

      rmSync(extensionPath, { recursive: true, force: true });
      const result = await syncRepoExtensionsForProject({
        ...discovery,
        projectId: project.id,
        repoPath,
      });

      const missing = installed ? await installedExtensionSourcesService.get(installed.id) : null;
      const disabled = instance ? await extensionInstancesService.get(instance.id) : null;

      expect(result).toMatchObject({ conflicting: [], enabled: [], missing: ["worktree-bootstrap"], skipped: [] });
      expect(missing?.status).toBe("missing");
      expect(disabled?.enabled).toBe(false);

      const repeated = await syncRepoExtensionsForProject({
        discover: false,
        ...discovery,
        projectId: project.id,
        repoPath,
      });
      expect(repeated.missing).toEqual(["worktree-bootstrap"]);
      expect(repeated.newlyMissing).toEqual([]);
      expect(result.newlyMissing).toEqual(["worktree-bootstrap"]);
    },
  );

  testRepo(
    "keeps the accepted repo-local revision when its mutable package.json is deleted",
    async ({
      tempRoot,
      projectService,
      extensionInstancesService,
      installedExtensionSourcesService,
      writeExtension,
      discovery,
    }) => {
      const project = await projectService.create({ name: "Repo Extensions" });
      const repoPath = join(tempRoot, "repo");
      const extensionPath = join(repoPath, ".pstdio", "extensions", "worktree-bootstrap");
      writeExtension(extensionPath, "worktree-bootstrap");

      await syncRepoExtensionsForProject({
        ...discovery,
        projectId: project.id,
        repoPath,
      });
      const installed = await installedExtensionSourcesService.getBySourcePath(extensionPath);
      const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });

      rmSync(join(extensionPath, "package.json"), { force: true });
      const result = await syncRepoExtensionsForProject({
        ...discovery,
        projectId: project.id,
        repoPath,
      });

      const missing = installed ? await installedExtensionSourcesService.get(installed.id) : null;
      const disabled = instance ? await extensionInstancesService.get(instance.id) : null;

      expect(result).toMatchObject({
        conflicting: [],
        enabled: ["worktree-bootstrap"],
        missing: [],
        skipped: [],
      });
      expect(missing?.status).toBe("loaded");
      expect(disabled?.enabled).toBe(true);
    },
  );

  testRepo(
    "marks repo-local folders missing when discovery is disabled",
    async ({
      tempRoot,
      projectService,
      extensionInstancesService,
      installedExtensionSourcesService,
      writeExtension,
      discovery,
    }) => {
      const project = await projectService.create({ name: "Repo Extensions" });
      const repoPath = join(tempRoot, "repo");
      const extensionPath = join(repoPath, ".pstdio", "extensions", "worktree-bootstrap");
      writeExtension(extensionPath, "worktree-bootstrap");

      await syncRepoExtensionsForProject({
        ...discovery,
        projectId: project.id,
        repoPath,
      });
      const installed = await installedExtensionSourcesService.getBySourcePath(extensionPath);
      const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });

      const result = await syncRepoExtensionsForProject({
        discover: false,
        ...discovery,
        projectId: project.id,
        repoPath,
      });

      const missing = installed ? await installedExtensionSourcesService.get(installed.id) : null;
      const disabled = instance ? await extensionInstancesService.get(instance.id) : null;

      expect(result).toMatchObject({ conflicting: [], enabled: [], missing: ["worktree-bootstrap"], skipped: [] });
      expect(missing?.status).toBe("missing");
      expect(disabled?.enabled).toBe(false);
    },
  );
});

testRepo(
  "rediscovery retains the original release of a catalog install in the project folder",
  async ({
    tempRoot,
    projectService,
    extensionService,
    installedExtensionSourcesService,
    writeExtension,
    discovery,
  }) => {
    const project = await projectService.create({ name: "Catalog tool" });
    const repoPath = join(tempRoot, "repo");
    const sourcePath = join(repoPath, ".pstdio", "extensions", "home");
    writeExtension(sourcePath, "home");
    const sourceRef = `https://github.com/pufflyai/prompt-studio@${"a".repeat(40)}#extensions/pstdio-home`;
    await extensionService.enableInstalledSourceForProject({
      displayName: "Home",
      extensionId: "pstdio.home",
      installName: "home",
      manifest: {},
      name: "home",
      projectId: project.id,
      sourcePath,
      sourceKind: "git",
      sourceRef,
    });
    await syncRepoExtensionsForProject({
      ...discovery,
      projectId: project.id,
      repoPath,
    });
    expect(await installedExtensionSourcesService.getBySourcePath(sourcePath)).toMatchObject({
      source_kind: "git",
      source_ref: sourceRef,
    });
  },
);

testRepo(
  "syncs extensions from the default workspace folder",
  async ({ tempRoot, projectService, extensionService, writeExtension, discovery }) => {
    const project = await projectService.create({ name: "Repo Extensions" });
    const repoA = join(tempRoot, "a");
    const repoB = join(tempRoot, "b");
    writeExtension(join(repoB, ".pstdio", "extensions", "repo-b"), "repo-b");
    writeExtension(join(repoA, ".pstdio", "extensions", "repo-a"), "repo-a");

    const workspace = {
      id: "home",
      project_id: "project-1",
      root_path: repoB,
      execution_kind: "local" as const,
      provider_id: "pstdio.root",
      provider_state: "ready" as const,
      provider_params_json: {},
      initializing: true,
      setup_error: null,
    };
    const input = {
      ...discovery,
      projectId: project.id,
      workspaceService: { getDefault: async () => workspace },
    };

    expect(await syncRepoExtensionsForProjectFolder(input)).toBeNull();
    expect(await extensionService.listProjectExtensionInstances(project.id)).toEqual([]);

    workspace.initializing = false;
    const result = await syncRepoExtensionsForProjectFolder(input);
    expect(result?.enabled).toEqual(["repo-b"]);
  },
);

testRepo(
  "does not import a restored tool that stays disabled during later discovery",
  async ({ tempRoot, projectService, extensionInstancesService, writeExtension, discovery }) => {
    const project = await projectService.create({ name: "Restored tool" });
    const repoPath = join(tempRoot, "restored");
    const extensionPath = join(repoPath, ".pstdio", "extensions", "restored-tool");
    const marker = join(tempRoot, "restored-code-ran");
    writeExtension(extensionPath, "restored-tool");
    writeFileSync(
      join(extensionPath, "extension.ts"),
      `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "ran");\nexport default {};\n`,
    );
    const input = { ...discovery, projectId: project.id, repoPath };
    await syncRepoExtensionsForProject({ ...input, enable: () => false });
    expect(existsSync(marker)).toBe(false);
    await syncRepoExtensionsForProject(input);
    expect(existsSync(marker)).toBe(false);
    const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });
    expect(instance?.enabled).toBe(false);
  },
);

testRepo(
  "keeps a disabled tool's accepted metadata when its mutable manifest is removed",
  async ({
    tempRoot,
    projectService,
    extensionService,
    extensionInstancesService,
    installedExtensionSourcesService,
    writeExtension,
    discovery,
  }) => {
    const project = await projectService.create({ name: "Accepted disabled tool" });
    const repoPath = join(tempRoot, "repo");
    const extensionPath = join(repoPath, ".pstdio", "extensions", "accepted-tool");
    writeExtension(extensionPath, "accepted-tool");
    const input = { ...discovery, projectId: project.id, repoPath };
    await syncRepoExtensionsForProject(input);
    const source = await installedExtensionSourcesService.getBySourcePath(extensionPath);
    const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });
    await extensionService.setProjectExtensionEnabled(instance!.id, false);
    rmSync(join(extensionPath, "package.json"));
    const result = await syncRepoExtensionsForProject(input);
    expect(result).toMatchObject({ missing: [], skipped: [], enabled: [] });
    expect((await installedExtensionSourcesService.get(source!.id))?.status).toBe("loaded");
    expect((await extensionInstancesService.get(instance!.id))?.enabled).toBe(false);
  },
);

// Windows and root ignore these permission bits.
if (process.platform !== "win32" && process.getuid?.() !== 0) {
  testRepo(
    "keeps an extension enabled while its folder cannot be read and still syncs the others",
    async ({ projectService, tempRoot, writeExtension, extensionService, discovery }) => {
      const project = await projectService.create({ name: "Denied Repo Extension" });
      const repoPath = join(tempRoot, "repo");
      const denied = join(repoPath, ".pstdio", "extensions", "a-denied");
      writeExtension(denied, "a-denied");
      const sync = () =>
        syncRepoExtensionsForProject({
          ...discovery,
          projectId: project.id,
          repoPath,
        });
      await sync();
      writeExtension(join(repoPath, ".pstdio", "extensions", "b-readable"), "b-readable");
      chmodSync(denied, 0o000);
      try {
        expect(await sync()).toMatchObject({ enabled: ["b-readable"], missing: [], skipped: ["a-denied"] });
        const records = await extensionService.listProjectExtensionInstances(project.id);
        expect(records.map(({ instance }) => instance.enabled)).toEqual([true, true]);
      } finally {
        chmodSync(denied, 0o755);
      }
    },
  );

  for (const deniedFolder of ["", ".pstdio"])
    testRepo(
      `keeps extensions enabled while the project folder cannot be read (${deniedFolder || "root"})`,
      async ({ projectService, tempRoot, writeExtension, extensionService, discovery }) => {
        const project = await projectService.create({ name: "Denied Project" });
        const repoPath = join(tempRoot, "repo");
        writeExtension(join(repoPath, ".pstdio", "extensions", "tool"), "tool");
        const sync = () =>
          syncRepoExtensionsForProject({
            ...discovery,
            projectId: project.id,
            repoPath,
          });
        await sync();
        chmodSync(join(repoPath, deniedFolder), 0o000);
        try {
          // An `.rejects` matcher would block the worker messages this read waits for.
          const error = await sync().then(
            () => null,
            (cause) => cause,
          );
          expect(String(error)).toContain("EACCES");
        } finally {
          chmodSync(join(repoPath, deniedFolder), 0o755);
        }
        const [record] = await extensionService.listProjectExtensionInstances(project.id);
        expect(record).toMatchObject({ instance: { enabled: true }, installedSource: { status: "loaded" } });
      },
    );
}

testRepo(
  "rediscovers a user extension with its original manifest, settings and files",
  async ({ tempRoot, projectService, extensionService, extensionInstancesService, writeExtension, discovery }) => {
    const project = await projectService.create({ name: "Existing extension" });
    const repoPath = join(tempRoot, "repo");
    const dir = join(repoPath, ".pstdio", "extensions", "my-tool");
    writeExtension(dir, "my-tool");
    const path = join(dir, "package.json");
    const manifest = JSON.stringify({
      ...JSON.parse(readFileSync(path, "utf8")),
      publisher: "user",
      engines: { pstdio: discovery.extensionApiMode.storage === "legacy" ? "^0.6.6" : "^0.7.0" },
    });
    writeFileSync(path, manifest);
    const storage = join(repoPath, ".pstdio", "extension-storage", "user.my-tool");
    mkdirSync(storage, { recursive: true });
    writeFileSync(join(storage, "draft.md"), "work in progress");
    const input = { ...discovery, projectId: project.id, repoPath };
    await syncRepoExtensionsForProject(input);
    const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });
    expect(instance?.enabled).toBe(true);
    await extensionInstancesService.update(instance!.id, { config_json: { layout: "compact" } });

    await syncRepoExtensionsForProject(input);
    const [restored] = await extensionService.listProjectExtensionInstances(project.id);
    expect(restored!.instance.id).toBe(instance!.id);
    expect(
      toProjectExtensionInstance(restored!.instance, restored!.installedSource, undefined, {
        extensionApiMode: discovery.extensionApiMode,
      }),
    ).toMatchObject({
      status: "loaded",
      extensionId: "user.my-tool",
      enabled: true,
      config: { layout: "compact" },
    });
    expect(readFileSync(path, "utf8")).toBe(manifest);
    expect(readFileSync(join(storage, "draft.md"), "utf8")).toBe("work in progress");
  },
);
