import { describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PreparationStoppedError } from "pst-extensions/preparation-client";
import { apiLogger } from "../../lib/logger";
import { createExtensionService } from "../../services/extension-service";
import { testExtensionServices } from "../../services/extension-services.test-fixture";
import { writeExtension } from "./default-extensions-test-fixtures";
import { createExtensionRootWatcher } from "./extension-root-watcher";
import { ExtensionWatchStopped } from "./extension-watch-process";
import { EXTENSION_INSTALLING_MARKER, resolvePstHome } from "./install-extension-source";
import { createInstalledExtensionRuntime, selectExistingSources } from "./installed-extension-runtime";

const wait = () => new Promise((resolve) => setTimeout(resolve, 0));

type Listener = (eventType: string, filename: string | Buffer | null) => void;

class FakeWatcher {
  closed = false;
  listener: Listener;

  constructor(listener: Listener) {
    this.listener = listener;
  }

  close() {
    this.closed = true;
  }
}

const createProcess = (onRefresh?: (sourcePath?: string) => Promise<void>) => ({
  adopt: async () => {},
  ensure: async () => {},
  dispose: () => {},
  refresh: onRefresh ?? (async () => {}),
  reconcile: onRefresh ?? (async () => {}),
});

// Shared no-op deps: these tests exercise watcher wiring, not harness or catalog behavior.
const noopRuntimeDeps = {
  harnessRegistry: {} as never,
  projectRuntimeCatalog: { invalidate: () => {} } as never,
  provisionWorkspacesUsingSource: async () => {},
};

describe("selectExistingSources", () => {
  test("does not watch or build an installed source while it is being replaced", () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-installing-runtime-source-"));
    const readySource = join(root, "ready");
    const installingSource = join(root, "installing");
    mkdirSync(readySource);
    mkdirSync(installingSource);
    writeFileSync(join(installingSource, EXTENSION_INSTALLING_MARKER), "");

    try {
      expect(selectExistingSources([{ source_path: readySource }, { source_path: installingSource }])).toEqual([
        { source_path: readySource },
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

for (const watcher of ["source", "root"]) {
  test(`reports ${watcher} watcher errors except for preparation cancelled by shutdown`, async () => {
    let report: ((error: Error) => void) | undefined;
    const runtime = createInstalledExtensionRuntime({
      ...noopRuntimeDeps,
      extensionService: {} as never,
      installedExtensionSourcesService: { list: async () => [] } as never,
      projectService: { list: async () => [] } as never,
      workspaceService: { getDefault: async () => null } as never,
      webviewBuilds: false,
      createRootWatcher: async (input) => {
        if (watcher === "root") report = input.onError;
        return createProcess();
      },
      createSourceWatcher: async (input) => {
        if (watcher === "source") report = input.onError;
        return createProcess();
      },
      createWebviewBuildManager: () => createProcess(),
    });
    try {
      await runtime.ready;
      using errors = spyOn(apiLogger, "error").mockImplementation(() => {});
      const stopped = new PreparationStoppedError("Extension preparation stopped.");
      report?.(stopped);
      expect(errors).toHaveBeenCalledTimes(1);
      await runtime.stopPreparation();
      report?.(stopped);
      report?.(new ExtensionWatchStopped());
      expect(errors).toHaveBeenCalledTimes(1);
      const failure = new Error("Cannot read extension");
      report?.(failure);
      expect(errors).toHaveBeenCalledTimes(2);
      expect(errors.mock.calls[1][0]).toMatchObject({ err: failure, event: `extensions.${watcher}_watcher.error` });
    } finally {
      await runtime.dispose();
    }
  });
}

describe("createInstalledExtensionRuntime", () => {
  test("does not wait for webview builds when refreshing after source changes", async () => {
    let resolveBackgroundBuild: (() => void) | undefined;
    let webviewRefreshCount = 0;
    const backgroundBuild = new Promise<void>((resolve) => {
      resolveBackgroundBuild = resolve;
    });

    const runtime = createInstalledExtensionRuntime({
      ...noopRuntimeDeps,
      extensionService: {
        reportBuildFailure: async () => {},
        reportBuildSuccess: async () => {},
      } as never,
      installedExtensionSourcesService: { list: async () => [] } as never,
      projectService: { list: async () => [] } as never,
      workspaceService: { getDefault: async () => null } as never,
      webviewBuilds: true,
      createRootWatcher: async () => createProcess(),
      createWebviewBuildManager: () =>
        createProcess(async () => {
          webviewRefreshCount += 1;
          if (webviewRefreshCount === 1) return;
          await backgroundBuild;
        }),
    });
    await runtime.ready;

    const refresh = runtime.refresh();
    await refresh;
    expect(webviewRefreshCount).toBe(2);

    resolveBackgroundBuild?.();
    await wait();
    await runtime.dispose();
  });

  test("watches the user extension root and every project folder extension root", async () => {
    let listExtensionRoots: (() => Promise<Array<{ path: string; ownerRoot: string }>>) | undefined;

    const runtime = createInstalledExtensionRuntime({
      ...noopRuntimeDeps,
      extensionService: {} as never,
      installedExtensionSourcesService: { list: async () => [] } as never,
      projectService: { list: async () => [{ id: "project-a" }] } as never,
      workspaceService: {
        getDefault: async () => ({
          id: "home",
          project_id: "project-1",
          root_path: "/repos/alpha",
          execution_kind: "local",
          provider_id: "pstdio.root",
          provider_state: "ready",
        }),
      } as never,
      webviewBuilds: false,
      createRootWatcher: async (config) => {
        listExtensionRoots = config.listExtensionRoots as never;
        return createProcess();
      },
    });
    await runtime.ready;

    const roots = (await listExtensionRoots?.()) ?? [];

    expect(roots.map((root) => root.path)).toEqual([
      join(resolvePstHome({ env: process.env }), "extensions"),
      join("/repos/alpha", ".pstdio", "extensions"),
    ]);
    expect(roots.map((root) => root.ownerRoot)).toEqual([resolvePstHome({ env: process.env }), "/repos/alpha"]);

    await runtime.dispose();
  });

  test("starts watching a repo linked after startup even when it has no extensions", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-live-repo-link-"));
    const repoPath = join(tempRoot, "late-repo");
    const repoRoot = join(repoPath, ".pstdio", "extensions");
    let repos: Array<{ path: string }> = [];
    const watchers: Array<{ path: string; watcher: FakeWatcher }> = [];

    const runtime = createInstalledExtensionRuntime({
      ...noopRuntimeDeps,
      extensionService: {} as never,
      installedExtensionSourcesService: { list: async () => [] } as never,
      projectService: { list: async () => [{ id: "project-a" }] } as never,
      workspaceService: {
        getDefault: async () =>
          repos[0]
            ? { root_path: repos[0].path, execution_kind: "local", provider_state: "ready", provider_id: "pstdio.root" }
            : null,
      } as never,
      webviewBuilds: false,
      createRootWatcher: (config) =>
        createExtensionRootWatcher({
          ...config,
          ensureRoot: () => {},
          watch: (path, listener) => {
            const watcher = new FakeWatcher(listener);
            watchers.push({ path, watcher });
            return watcher;
          },
        }),
    });
    await runtime.ready;

    try {
      expect(watchers.some((entry) => entry.path === repoRoot)).toBe(false);

      repos = [{ path: repoPath }];
      await runtime.refresh();
      while (!watchers.some((entry) => entry.path === repoRoot)) await wait();

      expect(watchers.some((entry) => entry.path === repoRoot)).toBe(true);
    } finally {
      await runtime.dispose();
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  testExtensionServices(
    "discovers and reconciles a repo-local extension as its root folder changes after startup",
    async (deps, tempRoot) => {
      const { projectService, installedExtensionSourcesService, extensionInstancesService, extensionApiMode } = deps;
      let refreshRuntime = async () => {};
      const extensionService = createExtensionService({ ...deps, onInstalledSourcesChanged: () => refreshRuntime() });
      const project = await projectService.create({ name: "Live Repo" });
      const repoPath = join(tempRoot, "repo");
      mkdirSync(repoPath, { recursive: true });
      const repoRoot = join(repoPath, ".pstdio", "extensions");
      const sourcePath = join(repoRoot, "repo-tool");
      const watchers: Array<{ path: string; watcher: FakeWatcher }> = [];
      let rootSyncComplete = Promise.withResolvers<void>();

      const runtime = createInstalledExtensionRuntime({
        ...noopRuntimeDeps,
        extensionApiMode,
        extensionService,
        installedExtensionSourcesService,
        projectService,
        workspaceService: {
          getDefault: async () => ({
            id: "home",
            project_id: "project-1",
            root_path: repoPath,
            execution_kind: "local",
            provider_id: "pstdio.root",
            provider_state: "ready",
          }),
        } as never,
        webviewBuilds: false,
        createRootWatcher: (config) =>
          createExtensionRootWatcher({
            ...config,
            listExtensionRoots: async () =>
              (await config.listExtensionRoots()).map((root) => {
                if (root.path !== repoRoot) return root;
                return {
                  ...root,
                  sync: async () => {
                    try {
                      const result = await root.sync();
                      rootSyncComplete.resolve();
                      return result;
                    } catch (error) {
                      rootSyncComplete.reject(error);
                      throw error;
                    }
                  },
                };
              }),
            debounceMs: 5,
            ensureRoot: () => {},
            watch: (path, listener) => {
              const watcher = new FakeWatcher(listener);
              watchers.push({ path, watcher });
              return watcher;
            },
          }),
      });
      await runtime.ready;
      refreshRuntime = runtime.refresh;

      try {
        writeExtension(sourcePath, "repo-tool", undefined, `^${extensionApiMode.apiVersion}`);

        const repoWatcher = watchers.find((entry) => entry.path === repoRoot);
        expect(repoWatcher).toBeDefined();
        repoWatcher?.watcher.listener("rename", "repo-tool");

        await rootSyncComplete.promise;

        const installed = await installedExtensionSourcesService.getBySourcePath(sourcePath);
        const instances = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });

        expect(installed).toMatchObject({ install_name: "repo-tool", source_kind: "local_path", status: "loaded" });
        expect(instances).toHaveLength(1);
        expect(instances[0]?.enabled).toBe(true);

        rootSyncComplete = Promise.withResolvers<void>();
        rmSync(sourcePath, { recursive: true, force: true });
        repoWatcher?.watcher.listener("rename", "repo-tool");

        await rootSyncComplete.promise;
        expect((await installedExtensionSourcesService.getBySourcePath(sourcePath))?.status).toBe("missing");

        const [reconciled] = await extensionInstancesService.list({ scope_id: project.id, scope_type: "project" });
        expect(reconciled?.enabled).toBe(false);
      } finally {
        await runtime.dispose();
      }
    },
  );
});

test.each([
  "/prepared-source",
  undefined,
])("refresh %s finishes while watcher initialization is pending", async (sourcePath) => {
  const watcher = Promise.withResolvers<ReturnType<typeof createProcess>>();
  let adopted = false;
  let finished = false;
  const runtime = createInstalledExtensionRuntime({
    ...noopRuntimeDeps,
    createRootWatcher: async () => createProcess(),
    createSourceWatcher: () => watcher.promise,
    createWebviewBuildManager: () => ({
      ...createProcess(),
      adopt: async () => {
        adopted = true;
      },
    }),
    extensionService: {} as never,
    installedExtensionSourcesService: {} as never,
    projectService: {} as never,
    workspaceService: {} as never,
    webviewBuilds: true,
  });
  const work = runtime.refresh(sourcePath).then(() => {
    finished = true;
  });
  try {
    await wait();
    expect(finished).toBe(true);
    if (sourcePath) expect(adopted).toBe(true);
  } finally {
    watcher.resolve(createProcess());
    await work;
    await runtime.dispose();
  }
});
