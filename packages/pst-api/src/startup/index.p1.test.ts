import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeExtension } from "../features/extensions/default-extensions-test-fixtures";
import type { WorkspacesRouteDeps } from "../features/workspaces/deps";
import { inProjectWorkspaceQueue } from "../features/workspaces/provision-coordinator";
import { makeDeps, readyRemoteResult } from "../features/workspaces/workspace-provider-reconciliation.fixture";
import { createTestApp } from "../test-utils/create-test-app";
import { runStartupTasks } from ".";
import { prepareSourceRefreshFixture } from "./source-refresh-source.fixture";

const waitFor = async (predicate: () => boolean | Promise<boolean>) => {
  const deadline = Date.now() + 10_000;
  while (!(await predicate())) {
    if (Date.now() >= deadline) throw new Error("Timed out waiting for startup background work");
    await Bun.sleep(10);
  }
};

test("startup resolves dependent workspaces after project folder setup and before queued sessions", async () => {
  const events: string[] = [];
  const provider = makeDeps({
    resolve: async () => {
      events.push("resolve");
      return readyRemoteResult("ready");
    },
  });
  const deps: Parameters<typeof runStartupTasks>[0] = provider.deps;
  const folder = Promise.withResolvers<void>();
  const setup = inProjectWorkspaceQueue(deps, "project-1", async () => {
    await folder.promise;
    events.push("folder ready");
  });
  const stop = new Error("End of session recovery");
  const startup = runStartupTasks(
    {
      ...deps,
      projectService: {
        ...deps.projectService,
        list: async () => {
          setImmediate(folder.resolve);
          return [{ id: "project-1" }] as Awaited<ReturnType<typeof deps.projectService.list>>;
        },
      },
    },
    undefined,
    {
      prepareDefaultExtensions: async () => {},
      recoverQueuedSessions: async () => {
        events.push("recover sessions");
        throw stop;
      },
    },
  );
  await expect(startup).rejects.toBe(stop);
  await setup;
  expect(events).toEqual(["folder ready", "resolve", "recover sessions"]);
});

test("startup repairs local provider references when the project folder was left initializing", async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-startup-recovery-"));
  const homeBefore = process.env.PSTDIO_HOME;
  const defaultsBefore = process.env.PSTDIO_DEFAULT_EXTENSIONS;
  process.env.PSTDIO_HOME = join(tempRoot, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  try {
    const app = await createTestApp();
    const background: Promise<void>[] = [];
    try {
      await app.startupSettled;
      const { deps } = app;
      const { workspaceService } = deps;
      const project = await deps.projectService.create({ name: "Interrupted setup" });
      const root = mkdtempSync(join(tempRoot, "project-"));
      const home = await workspaceService.ensureDefault({
        project_id: project.id,
        name: "Project folder",
        root_path: root,
      });
      await workspaceService.setInitializing(home.id, true);
      const folder = mkdtempSync(join(root, "agent-"));
      const workspace = await workspaceService.create({
        project_id: project.id,
        shorthand_base: "AGENT",
        provider_id: "fixture.local",
        provider_state: "ready",
      });
      await workspaceService.setSetupError(workspace.id, "Interrupted setup");
      await workspaceService.setInitializing(workspace.id, true);
      const providerRef = { version: 1, data: { folder } };
      await workspaceService.updateProviderProjection(workspace.id, {
        execution_kind: "local",
        root_path: folder,
        provider_ref_json: providerRef,
      });
      (deps as WorkspacesRouteDeps).workspaceProviderRuntime = {
        find: async () => ({
          context: {} as never,
          provider: {
            resolve: async () => {
              if ((await workspaceService.getDefault(project.id))?.initializing) throw new Error("Folder unavailable");
              return {
                state: "ready",
                executionKind: "local",
                providerRef,
                executionTarget: { kind: "local", rootPath: folder },
                capabilities: { files: "write", diff: false, merge: false, rebase: false, delete: true },
              };
            },
          } as never,
        }),
      };
      await runStartupTasks(deps, undefined, {
        prepareDefaultExtensions: async () => {},
        onBackgroundTask: (task) => background.push(task),
      });
      await Promise.all(background);
      expect(await workspaceService.getDefault(project.id)).toMatchObject({ initializing: false, setup_error: null });
      expect(await workspaceService.get(workspace.id)).toMatchObject({
        provider_state: "ready",
        root_path: folder,
        initializing: false,
        setup_error: null,
      });
    } finally {
      await Promise.allSettled(background);
      await app.close();
    }
  } finally {
    if (homeBefore === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = homeBefore;
    if (defaultsBefore === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
    else process.env.PSTDIO_DEFAULT_EXTENSIONS = defaultsBefore;
    rmSync(tempRoot, { recursive: true, force: true });
  }
}, 15_000);

describe("startup default extensions", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-startup-default-extensions-"));
  const previousDefaultExtensions = process.env.PSTDIO_DEFAULT_EXTENSIONS;
  const previousDisableEmbedManifest = process.env.PSTDIO_DISABLE_EMBED_MANIFEST;
  const previousPstdioHome = process.env.PSTDIO_HOME;

  const restoreEnv = () => {
    if (previousDefaultExtensions === undefined) {
      delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
    } else {
      process.env.PSTDIO_DEFAULT_EXTENSIONS = previousDefaultExtensions;
    }
    if (previousPstdioHome === undefined) {
      delete process.env.PSTDIO_HOME;
    } else {
      process.env.PSTDIO_HOME = previousPstdioHome;
    }
    if (previousDisableEmbedManifest === undefined) {
      delete process.env.PSTDIO_DISABLE_EMBED_MANIFEST;
    } else {
      process.env.PSTDIO_DISABLE_EMBED_MANIFEST = previousDisableEmbedManifest;
    }
  };

  afterEach(() => {
    restoreEnv();
  });

  afterAll(() => {
    restoreEnv();
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("installs configured default extensions during startup", async () => {
    const pstHome = join(tempRoot, "home-defaults");
    process.env.PSTDIO_HOME = pstHome;
    const source = prepareSourceRefreshFixture(join(tempRoot, "default-source"));
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([{ source, installName: "startup-fixture" }]);

    const { close } = await createTestApp({
      databasePath: ":memory:",
      storageRoot: join(tempRoot, "storage-defaults"),
    });

    await waitFor(() => existsSync(join(pstHome, "extensions/startup-fixture")));
    await close();

    expect(existsSync(join(pstHome, "extensions/startup-fixture"))).toBe(true);
  }, 40_000);

  test("tracks default extension preparation without blocking runtime readiness", async () => {
    process.env.PSTDIO_HOME = join(tempRoot, "home-background-defaults");
    process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
    const preparation = Promise.withResolvers<void>();
    let prepareCalled = false;
    const backgroundTasks: Promise<void>[] = [];
    const deps = {
      projectService: { list: async () => [] },
      sessionService: { listActive: async () => [] },
      extensionStorageService: {},
    } as unknown as Parameters<typeof runStartupTasks>[0];

    try {
      await runStartupTasks(deps, undefined, {
        onBackgroundTask: (task) => {
          backgroundTasks.push(task);
        },
        prepareDefaultExtensions: async () => {
          prepareCalled = true;
          await preparation.promise;
        },
      });

      expect(prepareCalled).toBe(true);
      expect(backgroundTasks.length).toBeGreaterThan(0);
      const backgroundTask = Promise.all(backgroundTasks);

      let backgroundSettled = false;
      void backgroundTask.then(() => {
        backgroundSettled = true;
      });
      await Bun.sleep(0);
      expect(backgroundSettled).toBe(false);

      preparation.resolve();
      await backgroundTask;
      expect(backgroundSettled).toBe(true);
    } finally {
      preparation.resolve();
    }
  });

  test.each([
    false,
    true,
  ])("continues other projects after Workspaces recovery fails (prepared: %s)", async (prepared) => {
    process.env.PSTDIO_HOME = join(tempRoot, `home-workspace-list-failure-${prepared}`);
    process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
    delete process.env.PSTDIO_DISABLE_EMBED_MANIFEST;
    const { deps, close } = await createTestApp({
      databasePath: join(tempRoot, `workspace-list-db-${prepared}`),
      storageRoot: join(tempRoot, `workspace-list-storage-${prepared}`),
    });
    const first = await deps.projectService.create({ name: "Unavailable project" });
    const second = await deps.projectService.create({ name: "Healthy project" });
    const list = spyOn(deps.workspaceService, "listForProviderReconciliation").mockImplementation(async (projectId) => {
      if (projectId === first.id) throw new Error("Workspace listing unavailable");
      return [];
    });
    const activate = spyOn(deps.extensionRuntimeCatalog, "activate");
    const background: Promise<void>[] = [];
    try {
      await runStartupTasks(deps, undefined, {
        ...(prepared ? { prepareDefaultExtensions: async () => {} } : {}),
        recoverOrphanedSessions: async () => {},
        onBackgroundTask: (task) => {
          background.push(task);
          void task.catch(() => {});
        },
      });
      await Promise.all(background);
      expect(activate.mock.calls.map(([projectId]) => projectId)).toContain(second.id);
    } finally {
      list.mockRestore();
      activate.mockRestore();
      await close();
    }
  });

  test("an existing project adopts Terminal once and preserves disable and uninstall choices", async () => {
    const name = "pstdio-terminal";
    process.env.PSTDIO_HOME = join(tempRoot, `home-${name}-upgrade`);
    delete process.env.PSTDIO_DISABLE_EMBED_MANIFEST;
    process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
    const options = {
      databasePath: join(tempRoot, `${name}-upgrade-db`),
      storageRoot: join(tempRoot, `${name}-upgrade-storage`),
    };
    const old = await createTestApp(options);
    const project = await old.deps.projectService.create({ name: "Existing project" });
    await old.close();
    const source = prepareSourceRefreshFixture(join(tempRoot, `${name}-upgrade-source`));
    const manifestPath = join(source, "package.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    writeFileSync(manifestPath, JSON.stringify({ ...manifest, name, publisher: "pstdio" }));
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([{ source, installName: name }]);
    const upgraded = await createTestApp(options);
    const toolFor = async (app: typeof upgraded) =>
      (await app.deps.extensionService.listProjectExtensionInstances(project.id)).find(
        ({ installedSource }) => installedSource.extension_id === `pstdio.${name}`,
      );
    try {
      await waitFor(async () => (await toolFor(upgraded))?.instance.enabled === true);
      await upgraded.deps.extensionService.setProjectExtensionEnabled((await toolFor(upgraded))!.instance.id, false);
    } finally {
      await upgraded.close();
    }
    const restarted = await createTestApp(options);
    try {
      expect((await toolFor(restarted))?.instance.enabled).toBe(false);
      await restarted.deps.extensionService.uninstallProjectExtension({
        projectId: project.id,
        instanceId: (await toolFor(restarted))!.instance.id,
      });
    } finally {
      await restarted.close();
    }
    const afterUninstall = await createTestApp(options);
    try {
      const background: Promise<void>[] = [];
      await runStartupTasks(afterUninstall.deps, undefined, { onBackgroundTask: (task) => background.push(task) });
      await Promise.all(background);
      expect(await toolFor(afterUninstall)).toBeUndefined();
      expect(await afterUninstall.deps.extensionService.getInstalledSource(name)).toBeNull();
      expect(existsSync(join(process.env.PSTDIO_HOME!, "extensions", name))).toBe(false);
    } finally {
      await afterUninstall.close();
    }
  });

  test("adopts a preinstalled Terminal for a legacy project when Terminal is optional", async () => {
    process.env.PSTDIO_HOME = join(tempRoot, "home-optional-terminal-upgrade");
    process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
    const handle = await createTestApp({ storageRoot: join(tempRoot, "optional-terminal-upgrade-storage") });
    try {
      const project = await handle.deps.projectService.create({ name: "Project from before Terminal extraction" });
      writeExtension(join(process.env.PSTDIO_HOME, "extensions/pstdio-terminal"), "pstdio-terminal");
      delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
      const background: Promise<void>[] = [];
      await runStartupTasks(handle.deps, undefined, { onBackgroundTask: (task) => background.push(task) });
      await Promise.all(background);
      const extensions = await handle.deps.extensionService.listProjectExtensionInstances(project.id);
      const terminal = extensions.find(
        ({ installedSource }) => installedSource.extension_id === "pstdio.pstdio-terminal",
      );
      expect(terminal?.instance.enabled).toBe(true);
    } finally {
      await handle.close();
    }
  });

  test("releases tracked default extension preparation when runtime startup is aborted", async () => {
    process.env.PSTDIO_HOME = join(tempRoot, "home-aborted-defaults");
    process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
    const controller = new AbortController();
    const fallback = Promise.withResolvers<void>();
    let preparationSignal: AbortSignal | undefined;
    const backgroundTasks: Promise<void>[] = [];
    const deps = {
      projectService: { list: async () => [] },
      sessionService: { listActive: async () => [] },
      extensionStorageService: {},
    } as unknown as Parameters<typeof runStartupTasks>[0];

    try {
      await runStartupTasks(deps, controller.signal, {
        onBackgroundTask: (task) => {
          backgroundTasks.push(task);
        },
        prepareDefaultExtensions: (signal) => {
          preparationSignal = signal;
          if (!signal) return fallback.promise;
          return new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
        },
      });

      expect(preparationSignal).toBe(controller.signal);
      expect(backgroundTasks.length).toBeGreaterThan(0);
      const backgroundTask = Promise.all(backgroundTasks);

      controller.abort();
      const closed = await Promise.race([backgroundTask.then(() => true), Bun.sleep(100).then(() => false)]);
      expect(closed).toBe(true);
    } finally {
      fallback.resolve();
    }
  });
});

test("activates surviving projects after a project is removed during user extension discovery", async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-startup-remove-during-discovery-"));
  const previousHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = join(tempRoot, "home");
  const sourcePath = join(process.env.PSTDIO_HOME, "extensions", "user-tool");
  writeExtension(sourcePath, "user-tool", "user");
  const { deps, close, startupSettled } = await createTestApp();
  const background: Promise<void>[] = [];
  try {
    await startupSettled;
    const removed = await deps.projectService.create({ name: "Removed project" });
    const surviving = await deps.projectService.create({ name: "Surviving project" });

    const activated: string[] = [];
    const unsubscribe = deps.extensionRuntimeCatalog.subscribeActivation((id) => activated.push(id));
    const startupDeps = {
      ...deps,
      extensionService: {
        ...deps.extensionService,
        syncInstalledSourceForProject: async (
          input: Parameters<typeof deps.extensionService.syncInstalledSourceForProject>[0],
        ) => {
          if (input.projectId === removed.id) await deps.projectService.delete(removed.id);
          return deps.extensionService.syncInstalledSourceForProject(input);
        },
      },
    };
    try {
      await runStartupTasks(startupDeps, undefined, {
        prepareDefaultExtensions: async () => {},
        recoverOrphanedSessions: async () => {},
        onBackgroundTask: (task) => {
          background.push(task);
          void task.catch(() => {});
        },
      });
      await Promise.all(background);
      expect(await deps.projectService.get(removed.id)).toBeNull();
      expect(activated).toEqual([surviving.id]);
      const instances = await deps.extensionService.listProjectExtensionInstances(surviving.id);
      expect(instances.map(({ installedSource }) => installedSource.source_path)).toContain(sourcePath);
    } finally {
      unsubscribe();
    }
  } finally {
    await Promise.allSettled(background);
    await close();
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("activates the other projects when one project fails to activate", async () => {
  const { close, deps, startupSettled } = await createTestApp();
  try {
    await startupSettled;
    await deps.projectService.create({ name: "First" });
    await deps.projectService.create({ name: "Second" });
    const [failing, healthy] = (await deps.projectService.list()).map(({ id }) => id);
    const { activate } = deps.extensionRuntimeCatalog;
    const activated: string[] = [];
    const spy = spyOn(deps.extensionRuntimeCatalog, "activate").mockImplementation(async (id) => {
      if (id === failing) throw new Error("An extension could not load.");
      activated.push(id);
      return activate(id);
    });
    const background: Promise<void>[] = [];
    try {
      await runStartupTasks(deps, undefined, {
        prepareDefaultExtensions: async () => {},
        onBackgroundTask: (task) => background.push(task),
      });
      await Promise.all(background);
      expect(activated).toEqual([healthy!]);
    } finally {
      spy.mockRestore();
    }
  } finally {
    await close();
  }
});
