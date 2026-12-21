import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjectExtensionRuntimeCatalog } from "./project-extension-runtime-catalog";
import type { RuntimeInvalidationReason } from "./project-extension-runtime-snapshot";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const sourceRow = (suffix: string) => {
  const dir = mkdtempSync(join(tmpdir(), "pstdio-runtime-coalescing-"));
  tempDirs.push(dir);
  writeFileSync(join(dir, "package.json"), "{}");
  return {
    instance: { id: `instance-${suffix}`, namespace: `lab-${suffix}`, enabled: true },
    installedSource: {
      id: `source-${suffix}`,
      extension_id: `pstdio.lab-${suffix}`,
      source_kind: "local_path" as const,
      source_path: dir,
      status: "loaded",
    },
  };
};

test("three concurrent upgrades with webviews reload the project runtime at most twice", async () => {
  const rows = ["a", "b", "c"].map(sourceRow);
  const loads: string[] = [];
  const catalog = createProjectExtensionRuntimeCatalog({
    // A real load hashes sources and starts backends, so later invalidations land while it runs.
    extensionService: { listEnabledSourcesForProject: async () => Bun.sleep(20).then(() => rows) } as never,
    projectService: { get: async (id: string) => ({ id, name: `Project ${id}`, shorthand: "PS" }) } as never,
    workspaceService: { list: async () => [], getDefault: async () => null } as never,
    loadSources: async () => ({ sources: [], diagnostics: [] }),
    observer: { onLoadStart: ({ reason }) => loads.push(reason) },
  });
  await catalog.get("p1");
  loads.length = 0;
  // Harness registries, schedules and upgrade activation read the catalog as soon as it changes.
  const reads: Promise<unknown>[] = [];
  const stop = catalog.subscribeInvalidation(() => reads.push(catalog.get("p1")));
  const invalidate = async (sourcePath: string, reason: RuntimeInvalidationReason) => {
    catalog.invalidate({ sourcePath, reason });
    await Bun.sleep(30);
  };
  // Each upgrade adopts its source, then reports the build and publication of two webviews.
  await Promise.all(
    rows.map(async ({ installedSource: { source_path: path } }) => {
      await invalidate(path, "source_changed");
      await invalidate(path, "webviews_built");
      for (let webview = 0; webview < 2; webview++) {
        await invalidate(path, "webviews_built");
        await invalidate(path, "webviews_built");
      }
    }),
  );
  await Promise.all(reads);
  stop();

  expect(loads.length).toBeGreaterThan(0);
  expect(loads.length).toBeLessThanOrEqual(2);
  // The reload that serves later readers started after the final invalidation.
  expect(catalog.readPublishedSnapshot("p1")).not.toBeNull();
});

for (const timing of ["loading", "waiting"]) {
  test(`finishing project setup releases a pending reload while ${timing} without publishing the stale candidate`, async () => {
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const discarded = Promise.withResolvers<void>();
    const loads: number[] = [];
    const published: number[] = [];
    let pause = false;
    const catalog = createProjectExtensionRuntimeCatalog({
      extensionService: {
        listEnabledSourcesForProject: async () => {
          if (pause) {
            started.resolve();
            await release.promise;
          }
          return [];
        },
      },
      projectService: { get: async (id: string) => ({ id, name: "Project", shorthand: "PS" }) } as never,
      workspaceService: { list: async () => [], getDefault: async () => null } as never,
      observer: {
        onLoadStart: ({ revision }) => loads.push(revision),
        onDiscard: () => discarded.resolve(),
        onPublish: ({ generation }) => published.push(generation),
      },
    });
    const projectId = "p";
    const first = await catalog.get(projectId);
    pause = true;
    catalog.invalidate({ projectId, reason: "enablement_changed" });
    const pending = catalog.get(projectId);
    try {
      await started.promise;
      catalog.invalidate({ projectId, reason: "enablement_changed" });
      if (timing === "waiting") {
        release.resolve();
        await discarded.promise;
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(loads).toEqual([0, 1]);
      }
      catalog.invalidate({ projectId, reason: "runtime_refresh" }, { flushPendingReload: true });
      const final = catalog.get(projectId);
      release.resolve();
      await discarded.promise;
      // The setup boundary supplies the final revision. No timer should be needed to start its load.
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(loads).toEqual([0, 1, 3]);
      const snapshot = await final;
      expect(await pending).toBe(snapshot);
      expect(catalog.readPublishedSnapshot(projectId)).toBe(snapshot);
      expect(published).toEqual([first.generation, snapshot.generation]);
    } finally {
      release.resolve();
      await pending;
      await catalog.close();
    }
  });
}
