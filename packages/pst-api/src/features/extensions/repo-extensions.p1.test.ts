import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import {
  createDb,
  createExtensionInstancesDBService,
  createExtensionUserDataDBService,
  createInstalledExtensionSourcesDBService,
  createProjectsDBService,
} from "pst-db";
import { createExtensionService } from "../../services/extension-service";
import { createProjectService } from "../../services/project-service";
import { createSyncService } from "../../services/sync-service";
import { EventBus } from "../sync/event-bus";
import { hashExtensionSource, loadExtensionSource } from "./extension-runtime";
import { toProjectExtensionInstance } from "./project-extension-instance";
import { syncRepoExtensionsForProject, syncRepoExtensionsForProjectFolder } from "./repo-extensions";

let close: (() => Promise<void>) | undefined;
let projectService: ReturnType<typeof createProjectService>;
let extensionService: ReturnType<typeof createExtensionService>;
let installedExtensionSourcesService: ReturnType<typeof createInstalledExtensionSourcesDBService>;
let extensionInstancesService: ReturnType<typeof createExtensionInstancesDBService>;
let tempRoot: string;

const writeExtension = (dir: string, name: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name,
      version: "1.0.0",
      displayName: name,
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    }),
  );
  writeFileSync(join(dir, "extension.ts"), "export default {};\n");
};

beforeEach(async () => {
  const result = await createDb({ path: ":memory:" });
  close = result.close;
  tempRoot = mkdtempSync(join(tmpdir(), "pstdio-repo-extensions-"));
  projectService = createProjectService({
    syncService: createSyncService({ db: result.db }),
    eventBus: new EventBus(),
    projectsDBService: createProjectsDBService(result.db),
  });
  installedExtensionSourcesService = createInstalledExtensionSourcesDBService(result.db);
  extensionInstancesService = createExtensionInstancesDBService(result.db);
  extensionService = createExtensionService({
    extensionInstancesService,
    installedExtensionSourcesService,
    extensionUserDataService: createExtensionUserDataDBService(result.db),
    recovery: { exclusive: <T>(_projectId: string, run: () => Promise<T>) => run() },
    projectService,
  });
});

afterEach(async () => {
  await close?.();
  rmSync(tempRoot, { recursive: true, force: true });
});

test("repo discovery uses only the unchanged default validated for this install", async () => {
  const repoPath = join(tempRoot, "repo");
  const targetPath = join(repoPath, ".pstdio", "extensions", "starter");
  writeExtension(targetPath, "starter");
  const loaded = await loadExtensionSource(targetPath, { accepted: true });
  const revision = loaded.preparedRevision!;
  const sourceHash = hashExtensionSource(targetPath);
  const imports: string[] = [];
  const discover = async (name: string, preparedRevision = revision) => {
    const { id: projectId } = await projectService.create({ name });
    const result = await syncRepoExtensionsForProject({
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
});

describe("syncRepoExtensionsForProject", () => {
  test("discovers repo-local extensions and enables them for a project", async () => {
    const project = await projectService.create({ name: "Repo Extensions" });
    const repoPath = join(tempRoot, "repo");
    const extensionPath = join(repoPath, ".pstdio", "extensions", "worktree-bootstrap");
    writeExtension(extensionPath, "worktree-bootstrap");

    const result = await syncRepoExtensionsForProject({
      extensionService,
      installedExtensionSourcesService,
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
  });

  test("rediscovers a user extension from 0.6 with its original manifest, settings and files", async () => {
    const project = await projectService.create({ name: "Existing extension" });
    const repoPath = join(tempRoot, "repo");
    const dir = join(repoPath, ".pstdio", "extensions", "my-tool");
    writeExtension(dir, "my-tool");
    const path = join(dir, "package.json");
    const manifest = JSON.stringify({
      ...JSON.parse(readFileSync(path, "utf8")),
      publisher: "user",
      engines: { pstdio: "^0.6.6" },
    });
    writeFileSync(path, manifest);
    const storage = join(repoPath, ".pstdio", "extension-storage", "user.my-tool");
    mkdirSync(storage, { recursive: true });
    writeFileSync(join(storage, "draft.md"), "work in progress");
    const input = { extensionService, installedExtensionSourcesService, projectId: project.id, repoPath };
    await syncRepoExtensionsForProject(input);
    const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });
    expect(instance?.enabled).toBe(true);
    await extensionInstancesService.update(instance!.id, { config_json: { layout: "compact" } });

    await syncRepoExtensionsForProject(input);
    const [restored] = await extensionService.listProjectExtensionInstances(project.id);
    expect(restored!.instance.id).toBe(instance!.id);
    expect(toProjectExtensionInstance(restored!.instance, restored!.installedSource)).toMatchObject({
      status: "loaded",
      extensionId: "user.my-tool",
      enabled: true,
      config: { layout: "compact" },
    });
    expect(readFileSync(path, "utf8")).toBe(manifest);
    expect(readFileSync(join(storage, "draft.md"), "utf8")).toBe("work in progress");
  });

  test("keeps a repo-local extension disabled during later discovery", async () => {
    const project = await projectService.create({ name: "Disabled Repo Extension" });
    const repoPath = join(tempRoot, "repo");
    const extensionPath = join(repoPath, ".pstdio", "extensions", "worktree-bootstrap");
    writeExtension(extensionPath, "worktree-bootstrap");
    writeFileSync(
      join(extensionPath, "extension.ts"),
      'export default { commands: { hello: { title: "Hello", params: {}, run: () => "hello" } } };\n',
    );

    await syncRepoExtensionsForProject({
      extensionService,
      installedExtensionSourcesService,
      projectId: project.id,
      repoPath,
    });
    const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });
    expect(instance).toBeDefined();
    await extensionService.setProjectExtensionEnabled(instance!.id, false);
    const accepted = await installedExtensionSourcesService.getBySourcePath(extensionPath);
    expect(accepted?.manifest_json.commands).toEqual(["hello"]);

    await syncRepoExtensionsForProject({
      extensionService,
      installedExtensionSourcesService,
      projectId: project.id,
      repoPath,
    });

    const disabled = await extensionInstancesService.get(instance!.id);
    expect(disabled?.enabled).toBe(false);
    expect((await installedExtensionSourcesService.getBySourcePath(extensionPath))?.manifest_json).toEqual(
      accepted?.manifest_json,
    );
  });

  test("marks removed repo-local folders missing without deleting rows", async () => {
    const project = await projectService.create({ name: "Repo Extensions" });
    const repoPath = join(tempRoot, "repo");
    const extensionPath = join(repoPath, ".pstdio", "extensions", "worktree-bootstrap");
    writeExtension(extensionPath, "worktree-bootstrap");

    await syncRepoExtensionsForProject({
      extensionService,
      installedExtensionSourcesService,
      projectId: project.id,
      repoPath,
    });
    const installed = await installedExtensionSourcesService.getBySourcePath(extensionPath);
    const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });

    rmSync(extensionPath, { recursive: true, force: true });
    const result = await syncRepoExtensionsForProject({
      extensionService,
      installedExtensionSourcesService,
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
      extensionService,
      installedExtensionSourcesService,
      projectId: project.id,
      repoPath,
    });
    expect(repeated.missing).toEqual(["worktree-bootstrap"]);
    expect(repeated.newlyMissing).toEqual([]);
    expect(result.newlyMissing).toEqual(["worktree-bootstrap"]);
  });

  // Windows and root ignore these permission bits.
  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "keeps an extension enabled while its folder cannot be read and still syncs the others",
    async () => {
      const project = await projectService.create({ name: "Denied Repo Extension" });
      const repoPath = join(tempRoot, "repo");
      const denied = join(repoPath, ".pstdio", "extensions", "a-denied");
      writeExtension(denied, "a-denied");
      const sync = () =>
        syncRepoExtensionsForProject({
          extensionService,
          installedExtensionSourcesService,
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

  test.skipIf(process.getuid?.() === 0 || process.platform === "win32").each(["", ".pstdio"])(
    "keeps extensions enabled while the project folder cannot be read (%p)",
    async (deniedFolder) => {
      const project = await projectService.create({ name: "Denied Project" });
      const repoPath = join(tempRoot, "repo");
      writeExtension(join(repoPath, ".pstdio", "extensions", "tool"), "tool");
      const sync = () =>
        syncRepoExtensionsForProject({
          extensionService,
          installedExtensionSourcesService,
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
});

test("keeps the accepted repo-local revision when its mutable package.json is deleted", async () => {
  const project = await projectService.create({ name: "Repo Extensions" });
  const repoPath = join(tempRoot, "repo");
  const extensionPath = join(repoPath, ".pstdio", "extensions", "worktree-bootstrap");
  writeExtension(extensionPath, "worktree-bootstrap");

  await syncRepoExtensionsForProject({
    extensionService,
    installedExtensionSourcesService,
    projectId: project.id,
    repoPath,
  });
  const installed = await installedExtensionSourcesService.getBySourcePath(extensionPath);
  const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });

  rmSync(join(extensionPath, "package.json"), { force: true });
  const result = await syncRepoExtensionsForProject({
    extensionService,
    installedExtensionSourcesService,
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
});

test("marks repo-local folders missing when discovery is disabled", async () => {
  const project = await projectService.create({ name: "Repo Extensions" });
  const repoPath = join(tempRoot, "repo");
  const extensionPath = join(repoPath, ".pstdio", "extensions", "worktree-bootstrap");
  writeExtension(extensionPath, "worktree-bootstrap");

  await syncRepoExtensionsForProject({
    extensionService,
    installedExtensionSourcesService,
    projectId: project.id,
    repoPath,
  });
  const installed = await installedExtensionSourcesService.getBySourcePath(extensionPath);
  const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });

  const result = await syncRepoExtensionsForProject({
    discover: false,
    extensionService,
    installedExtensionSourcesService,
    projectId: project.id,
    repoPath,
  });

  const missing = installed ? await installedExtensionSourcesService.get(installed.id) : null;
  const disabled = instance ? await extensionInstancesService.get(instance.id) : null;

  expect(result).toMatchObject({ conflicting: [], enabled: [], missing: ["worktree-bootstrap"], skipped: [] });
  expect(missing?.status).toBe("missing");
  expect(disabled?.enabled).toBe(false);
});

test("rediscovery retains the original release of a catalog install in the project folder", async () => {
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
    extensionService,
    installedExtensionSourcesService,
    projectId: project.id,
    repoPath,
  });
  expect(await installedExtensionSourcesService.getBySourcePath(sourcePath)).toMatchObject({
    source_kind: "git",
    source_ref: sourceRef,
  });
});

test("syncs extensions from the default workspace folder", async () => {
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
    extensionService,
    installedExtensionSourcesService,
    projectId: project.id,
    workspaceService: { getDefault: async () => workspace },
  };

  expect(await syncRepoExtensionsForProjectFolder(input)).toBeNull();
  expect(await extensionService.listProjectExtensionInstances(project.id)).toEqual([]);

  workspace.initializing = false;
  const result = await syncRepoExtensionsForProjectFolder(input);
  expect(result?.enabled).toEqual(["repo-b"]);
});

test("does not import a restored tool that stays disabled during later discovery", async () => {
  const project = await projectService.create({ name: "Restored tool" });
  const repoPath = join(tempRoot, "restored");
  const extensionPath = join(repoPath, ".pstdio", "extensions", "restored-tool");
  const marker = join(tempRoot, "restored-code-ran");
  writeExtension(extensionPath, "restored-tool");
  writeFileSync(
    join(extensionPath, "extension.ts"),
    `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "ran");\nexport default {};\n`,
  );
  const input = { extensionService, installedExtensionSourcesService, projectId: project.id, repoPath };
  await syncRepoExtensionsForProject({ ...input, enable: () => false });
  expect(existsSync(marker)).toBe(false);
  await syncRepoExtensionsForProject(input);
  expect(existsSync(marker)).toBe(false);
  const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });
  expect(instance?.enabled).toBe(false);
});

test("keeps a disabled tool's accepted metadata when its mutable manifest is removed", async () => {
  const project = await projectService.create({ name: "Accepted disabled tool" });
  const repoPath = join(tempRoot, "repo");
  const extensionPath = join(repoPath, ".pstdio", "extensions", "accepted-tool");
  writeExtension(extensionPath, "accepted-tool");
  const input = { extensionService, installedExtensionSourcesService, projectId: project.id, repoPath };
  await syncRepoExtensionsForProject(input);
  const source = await installedExtensionSourcesService.getBySourcePath(extensionPath);
  const [instance] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });
  await extensionService.setProjectExtensionEnabled(instance!.id, false);
  rmSync(join(extensionPath, "package.json"));
  const result = await syncRepoExtensionsForProject(input);
  expect(result).toMatchObject({ missing: [], skipped: [], enabled: [] });
  expect((await installedExtensionSourcesService.get(source!.id))?.status).toBe("loaded");
  expect((await extensionInstancesService.get(instance!.id))?.enabled).toBe(false);
});
