import { expect } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readAcceptedRevision, stopExtensionPreparation } from "pst-extensions";
import { createExtensionService } from "../../services/extension-service";
import { type ExtensionFixtureDeps, testExtensionServices } from "../../services/extension-services.test-fixture";
import { EventBus } from "../sync/event-bus";
import { hashExtensionSourceAsync } from "./extension-runtime";
import { defaultWebviewCacheRoot } from "./extension-webview-build-paths";
import { resolveManagedWebviewPaths } from "./extension-webviews";
import { createInstalledExtensionRuntime } from "./installed-extension-runtime";
import { syncRepoExtensionsForProject } from "./repo-extensions";
import { createRuntimeCandidateInspection } from "./runtime-candidate-inspection";
import { createTestExtensionSource } from "./test-utils/create-test-extension-source";
import { writeExtension } from "./test-utils/webview-build-fixture";

const createFixture = async (
  deps: ExtensionFixtureDeps,
  root: string,
  onInstalledSourcesChanged?: (path?: string) => Promise<void>,
) => {
  const {
    extensionApiMode,
    projectService,
    extensionInstancesService: instances,
    installedExtensionSourcesService: sources,
  } = deps;
  const eventBus = new EventBus();
  const extensionService = createExtensionService({ ...deps, eventBus, onInstalledSourcesChanged });
  const project = await projectService.create({ name: "Restored" });
  const otherProject = await projectService.create({ name: "Shared" });
  const sourcePath = createTestExtensionSource({
    extensionApiMode,
    root: join(root, "repo", ".pstdio"),
    name: "restored-candidate",
    installName: "restored-candidate",
    displayName: "Restored candidate",
  });
  const marker = join(root, "executed");
  const edit = (version: number) =>
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, ${JSON.stringify(String(version))});\nexport default {};\n`,
    );
  edit(0);
  // Use the actual restoration/discovery policy, which registers manifest-only metadata.
  await syncRepoExtensionsForProject({
    extensionApiMode,
    extensionService,
    installedExtensionSourcesService: sources,
    projectId: project.id,
    repoPath: join(root, "repo"),
    enable: () => false,
  });
  const source = (await sources.getBySourcePath(sourcePath))!;
  const [instance] = await instances.list({ installed_extension_id: source.id });
  return {
    extensionApiMode,
    root,
    instances,
    sources,
    eventBus,
    extensionService,
    projectService,
    project,
    otherProject,
    sourcePath,
    source,
    instance: instance!,
    marker,
    edit,
    isEligible: async () =>
      (await instances.list({ installed_extension_id: source.id, scope_type: "project" })).some((row) => row.enabled),
  };
};

type Setup = (changed?: (path?: string) => Promise<void>) => ReturnType<typeof createFixture>;
const testCandidate = (name: string, run: (setup: Setup) => Promise<void>) =>
  testExtensionServices(name, async (deps, root) => {
    const previousHome = process.env.PSTDIO_HOME;
    process.env.PSTDIO_HOME = join(root, "home");
    try {
      await run((changed) => createFixture(deps, root, changed));
    } finally {
      try {
        await stopExtensionPreparation();
      } finally {
        if (previousHome === undefined) delete process.env.PSTDIO_HOME;
        else process.env.PSTDIO_HOME = previousHome;
      }
    }
  });

const fail = (error: unknown) => {
  throw error;
};

const runtimeInput = (f: Awaited<ReturnType<typeof createFixture>>) => ({
  extensionApiMode: f.extensionApiMode,
  eventBus: f.eventBus,
  extensionService: f.extensionService,
  installedExtensionSourcesService: f.sources,
  projectService: f.projectService,
  harnessRegistry: {} as never,
  workspaceService: {} as never,
  projectRuntimeCatalog: { invalidate: () => {}, readPublishedSnapshot: () => null, loadingHealth: () => [] } as never,
  provisionWorkspacesUsingSource: async () => {},
  createRootWatcher: async () => ({ dispose: () => {}, refresh: async () => {} }),
  createSourceWatcher: async () => ({ adopt: async () => {}, dispose: () => {}, refresh: async () => {} }),
});

testCandidate("restored metadata stays inactive until a project enables candidate inspection", async (setup) => {
  const f = await setup();
  const inspector = createRuntimeCandidateInspection({
    extensionApiMode: f.extensionApiMode,
    acceptedId: async (path) => (await readAcceptedRevision(path, f.extensionApiMode))?.id,
    isEligible: f.isEligible,
    onError: fail,
  });
  try {
    expect(f.source.status).toBe("loaded");
    expect(f.instance.enabled).toBe(false);
    await inspector.inspect(f.sourcePath);
    expect(existsSync(f.marker)).toBe(false);

    await f.extensionService.setProjectExtensionEnabled(f.instance.id, true);
    f.edit(1);
    await inspector.inspect(f.sourcePath);
    expect(existsSync(f.marker)).toBe(true);

    const shared = await f.instances.create({
      installed_extension_id: f.source.id,
      scope_type: "project",
      scope_id: f.otherProject.id,
      enabled: true,
    });
    await f.extensionService.setProjectExtensionEnabled(f.instance.id, false);
    f.edit(2);
    rmSync(f.marker);
    await inspector.inspect(f.sourcePath);
    expect(existsSync(f.marker)).toBe(true);

    await f.extensionService.setProjectExtensionEnabled(shared.id, false);
    f.edit(3);
    rmSync(f.marker);
    await inspector.inspect(f.sourcePath);
    expect(existsSync(f.marker)).toBe(false);
  } finally {
    await inspector.dispose();
  }
});

testCandidate("revoking the final project during identity lookup prevents candidate execution", async (setup) => {
  const f = await setup();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const inspector = createRuntimeCandidateInspection({
    extensionApiMode: f.extensionApiMode,
    acceptedId: async () => {
      entered.resolve();
      await release.promise;
      return undefined;
    },
    isEligible: f.isEligible,
    onError: fail,
  });
  let work: Promise<void> | undefined;
  try {
    await f.extensionService.setProjectExtensionEnabled(f.instance.id, true);
    work = inspector.inspect(f.sourcePath);
    await entered.promise;
    await f.extensionService.setProjectExtensionEnabled(f.instance.id, false);
    release.resolve();
    await work;
    expect(existsSync(f.marker)).toBe(false);
  } finally {
    release.resolve();
    await inspector.dispose();
    await work;
  }
});

testCandidate("disabling the last project retires a running candidate through real instance events", async (setup) => {
  const f = await setup();
  const entered = Promise.withResolvers<void>();
  const disconnected = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const gate = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      request.signal.addEventListener("abort", () => disconnected.resolve(), { once: true });
      entered.resolve();
      await release.promise;
      return new Response("continue");
    },
  });
  let changed: (path: string) => Promise<unknown> = async () => {};
  const runtime = createInstalledExtensionRuntime({
    ...runtimeInput(f),
    webviewBuilds: false,
    createSourceWatcher: async (input) => {
      changed = async (path) => {
        await input.onSourceChanged(path);
        await input.afterSourceChanged?.(path);
      };
      return { adopt: async () => {}, dispose: () => {}, refresh: async () => {} };
    },
  });
  try {
    await runtime.ready;
    await f.extensionService.setProjectExtensionEnabled(f.instance.id, true);
    writeFileSync(
      join(f.sourcePath, "extension.ts"),
      `await fetch(${JSON.stringify(gate.url.href)});\nimport { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(f.marker)}, "resumed");\nexport default {};\n`,
    );
    await changed(f.sourcePath);
    await entered.promise;
    await f.extensionService.setProjectExtensionEnabled(f.instance.id, false);
    expect(
      await Promise.race([disconnected.promise.then(() => "retired"), Bun.sleep(1000).then(() => "still running")]),
    ).toBe("retired");
    release.resolve();
    await runtime.refresh();
    expect(existsSync(f.marker)).toBe(false);
  } finally {
    release.resolve();
    await runtime.dispose();
    await gate.stop(true);
  }
});

testCandidate("default webview preparation leaves restored sources inactive until enabled", async (setup) => {
  const f = await setup();
  const runtime = createInstalledExtensionRuntime({
    ...runtimeInput(f),
    webviewBuilds: true,
  });
  try {
    await runtime.ready;
    await runtime.ensureWebviews(f.source.id);
    expect(existsSync(f.marker)).toBe(false);
    await f.extensionService.setProjectExtensionEnabled(f.instance.id, true);
    await runtime.refresh(f.sourcePath);
    await runtime.ensureWebviews(f.source.id);
    expect(existsSync(f.marker)).toBe(true);
    await f.extensionService.setProjectExtensionEnabled(f.instance.id, false);
    f.edit(1);
    rmSync(f.marker);
    await runtime.refresh(f.sourcePath);
    await runtime.ensureWebviews(f.source.id);
    expect(existsSync(f.marker)).toBe(false);
  } finally {
    await runtime.dispose();
  }
});

testCandidate(
  "last-project disable retires executable webview inspection without discarding metadata",
  async (setup) => {
    const f = await setup();
    const entered = Promise.withResolvers<void>();
    const disconnected = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const gate = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: async (request) => {
        request.signal.addEventListener("abort", () => disconnected.resolve(), { once: true });
        entered.resolve();
        await release.promise;
        return new Response("continue");
      },
    });
    await f.extensionService.setProjectExtensionEnabled(f.instance.id, true);
    writeFileSync(
      join(f.sourcePath, "extension.ts"),
      `await fetch(${JSON.stringify(gate.url.href)});\nimport { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(f.marker)}, "resumed");\nexport default {};\n`,
    );
    const runtime = createInstalledExtensionRuntime({ ...runtimeInput(f), webviewBuilds: true });
    let work: Promise<unknown> | undefined;
    try {
      await runtime.ready;
      work = runtime.ensureWebviews(f.source.id);
      await entered.promise;
      await f.extensionService.setProjectExtensionEnabled(f.instance.id, false);
      expect(
        await Promise.race([disconnected.promise.then(() => "retired"), Bun.sleep(1000).then(() => "still running")]),
      ).toBe("retired");
      release.resolve();
      await work;
      expect(existsSync(f.marker)).toBe(false);
      expect((await f.sources.get(f.source.id))?.status).toBe("loaded");
    } finally {
      release.resolve();
      await runtime.dispose();
      await work;
      await gate.stop(true);
    }
  },
);

testCandidate(
  "first explicit enable completes its frontend after acquiring project execution ownership",
  async (setup) => {
    let runtime: ReturnType<typeof createInstalledExtensionRuntime> | undefined;
    const f = await setup(async (path) => {
      await runtime?.refresh(path);
    });
    const sourcePath = join(f.root, "newly-enabled");
    writeExtension(sourcePath, { main: "src/main.ts" }, { extensionApiMode: f.extensionApiMode });
    const entry = join(sourcePath, "extension.ts");
    writeFileSync(
      entry,
      readFileSync(entry, "utf8").replace('id: "main",', 'id: "main", ref: { kind: "view", id: "main" },'),
    );
    runtime = createInstalledExtensionRuntime({ ...runtimeInput(f), webviewBuilds: true });
    try {
      await runtime.ready;
      expect(existsSync(f.marker)).toBe(false);
      const enabled = await f.extensionService.enableInstalledSourceForProject({
        projectId: f.project.id,
        installName: "lab",
        name: "lab",
        displayName: "Lab",
        extensionId: "pstdio.lab",
        sourcePath,
        sourceKind: "local_path",
        manifest: JSON.parse(readFileSync(join(sourcePath, "package.json"), "utf8")),
      });
      expect(enabled.instance.enabled).toBe(true);
      const frontend = resolveManagedWebviewPaths({
        installedExtensionId: enabled.installedSource.id,
        webviewCacheRoot: defaultWebviewCacheRoot(process.env),
        webviewId: "pstdio.lab.view.main",
      });
      expect(existsSync(join(frontend.distDir, "module.js"))).toBe(true);
      expect(existsSync(f.marker)).toBe(false);
    } finally {
      await runtime.dispose();
    }
  },
);

testCandidate("restoration clears rejected source feedback without a runtime event bus", async (setup) => {
  const f = await setup();
  let changed = async () => {};
  const runtime = createInstalledExtensionRuntime({
    ...runtimeInput(f),
    eventBus: undefined,
    webviewBuilds: false,
    createSourceWatcher: async (input) => {
      changed = async () => {
        await input.afterSourceChanged?.(f.sourcePath);
      };
      return { adopt: async () => {}, dispose: () => {}, refresh: async () => {} };
    },
  });
  try {
    await runtime.ready;
    await f.sources.updateLoadState(f.source.id, {
      status: "error",
      source_hash: await hashExtensionSourceAsync(f.sourcePath),
      last_error_json: { code: "extension_webview_build_failed", rejectedSourceHash: "rejected" },
    });
    await changed();
    expect(await f.sources.get(f.source.id)).toMatchObject({ status: "loaded", last_error_json: null });
  } finally {
    await runtime.dispose();
  }
});
