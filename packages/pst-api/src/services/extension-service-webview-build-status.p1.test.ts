import { describe, expect } from "bun:test";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { toProjectExtensionInstance } from "../features/extensions/project-extension-instance";
import { EventBus } from "../features/sync/event-bus";
import { createExtensionService } from "./extension-service";
import { type ExtensionFixtureDeps, testExtensionServices } from "./extension-services.test-fixture";

testExtensionServices("does not clear a current entry failure with success from a replaced entry", async (deps) => {
  const { installedExtensionSourcesService } = deps;

  const service = createExtensionService({
    ...deps,
  });
  const sourcePath = "/extensions/lab";
  const original = entryFor(sourcePath);
  const current = { ...original, path: "./current.ts" };
  const registered = await service.registerInstalledSource({
    installName: "lab",
    displayName: "Lab",
    extensionId: "pstdio.lab",
    manifest: { views: [{ id: "page", body: { kind: "webview", entry: current } }] },
    name: "lab",
    sourceHash: "hash-1",
    sourceKind: "local_path",
    sourcePath,
  });
  await service.reportWebviewBuildFailure(registered.id, "pstdio.lab.view.page", new Error("Current entry failed"), {
    updatedAt: registered.updated_at,
    sourceHash: "hash-1",
    sourcePath,
  });
  await service.reportWebviewBuildSuccess(registered.id, "pstdio.lab.view.page", {
    updatedAt: registered.updated_at,
    sourceHash: "hash-1",
    sourcePath,
  });
  expect(await installedExtensionSourcesService.get(registered.id)).toMatchObject({
    status: "error",
    last_error_json: { message: "Current entry failed" },
    loaded_revision: null,
  });
});

testExtensionServices("publication completion emits a distinct conditional version only once", async (deps) => {
  const { installedExtensionSourcesService } = deps;

  const events = new EventBus();
  const service = createExtensionService({
    ...deps,
    eventBus: events,
  });
  const sourcePath = "/extensions/publication";
  const source = await service.registerInstalledSource({
    installName: "publication",
    displayName: "Publication",
    extensionId: "pstdio.publication",
    manifest: {},
    name: "publication",
    sourceHash: "hash",
    sourceKind: "local_path",
    sourcePath,
  });
  const expected = { updatedAt: source.updated_at, sourceHash: "hash", sourcePath };
  const seq = events.seq;
  expect(await service.reportWebviewPublication(source.id, "webviews:published-a", expected)).toEqual({
    status: "reported",
  });
  const published = (await installedExtensionSourcesService.get(source.id))!;
  expect(published.loaded_revision).toBe("webviews:published-a");
  expect(events.getSince(seq)).toHaveLength(1);
  expect(await service.reportWebviewPublication(source.id, "webviews:published-a", expected)).toEqual({
    status: "reported",
  });
  expect(events.getSince(seq)).toHaveLength(1);
  expect(await service.reportWebviewPublication(source.id, "webviews:obsolete", expected)).toEqual({
    status: "source-changed",
  });
  expect(
    await service.reportWebviewPublication(source.id, "webviews:replaced", { ...expected, sourcePath: "/replaced" }),
  ).toEqual({ status: "obsolete" });
  expect((await installedExtensionSourcesService.get(source.id))?.loaded_revision).toBe("webviews:published-a");
});

const entryFor = (sourcePath: string) => ({
  kind: "package-asset" as const,
  path: "./view.ts",
  baseUrl: pathToFileURL(join(sourcePath, "extension.ts")).href,
});
const manifestFor = (id: string, sourcePath: string) => ({
  id,
  views: [{ id: "page", body: { kind: "webview", entry: entryFor(sourcePath) } }],
});

const reportedSource = (
  result: Awaited<ReturnType<ReturnType<typeof createExtensionService>["reportWebviewBuildSuccess"]>>,
) => {
  expect(result.status).toBe("reported");
  if (result.status !== "reported") throw new Error("Expected a current build report");
  return result.source;
};

for (const outcome of ["success", "failure"]) {
  testExtensionServices(`ignores a late build ${outcome} after uninstall`, async (deps) => {
    const { installedExtensionSourcesService, projectService } = deps;
    let refresh = async () => {};
    const buildService = createExtensionService({
      ...deps,
      onInstalledSourcesChanged: () => refresh(),
    });
    const project = await projectService.create({ name: "Removed extension" });
    const enabled = await buildService.enableInstalledSourceForProject({
      projectId: project.id,
      installName: "lab",
      displayName: "Lab",
      extensionId: "pstdio.lab",
      manifest: manifestFor("pstdio.lab", "/extensions/lab"),
      name: "lab",
      sourcePath: "/extensions/lab",
    });
    const expectedSource = {
      updatedAt: enabled.installedSource.updated_at,
      sourcePath: enabled.installedSource.source_path,
    };
    const report = async () =>
      outcome === "success"
        ? await buildService.reportWebviewBuildSuccess(
            enabled.installedSource.id,
            "pstdio.lab.view.page",
            expectedSource,
          )
        : await buildService.reportWebviewBuildFailure(
            enabled.installedSource.id,
            "pstdio.lab.view.page",
            new Error("Late failure"),
            expectedSource,
          );
    refresh = async () => {
      expect((await report()).status).toBe("obsolete");
    };
    await Promise.race([
      buildService.uninstallProjectExtension({ projectId: project.id, instanceId: enabled.instance.id }),
      Bun.sleep(1000).then(() => {
        throw new Error("Uninstall refresh retained source ownership while reporting a build");
      }),
    ]);
    expect(await installedExtensionSourcesService.get(enabled.installedSource.id)).toBeNull();
  });
}
const health = async ({ installedExtensionSourcesService, extensionApiMode }: ExtensionFixtureDeps, id: string) =>
  toProjectExtensionInstance(
    { id: "instance", scope_id: "project", display_name_override: null, enabled: true, config_json: {} },
    (await installedExtensionSourcesService.get(id))!,
    undefined,
    { extensionApiMode },
  ).lastError?.message;

describe("extensionService webview build status", () => {
  testExtensionServices("records webview build failures and clears them after a successful rebuild", async (deps) => {
    const { installedExtensionSourcesService } = deps;

    const eventBus = new EventBus();
    const events: { table: string; op: string; data: unknown }[] = [];
    let refreshCount = 0;
    eventBus.subscribe((event) => events.push(event));
    const buildService = createExtensionService({
      ...deps,
      eventBus,
      onInstalledSourcesChanged: () => {
        refreshCount += 1;
      },
    });

    const registered = await buildService.registerInstalledSource({
      installName: "lab",
      displayName: "Lab",
      extensionId: "pstdio.lab",
      manifest: manifestFor("pstdio.lab", "/extensions/lab"),
      name: "lab",
      sourceHash: "hash-1",
      sourceKind: "local_path",
      sourcePath: "/extensions/lab",
    });
    refreshCount = 0;

    const failed = await buildService.reportWebviewBuildFailure(
      registered.id,
      "pstdio.lab.view.page",
      new Error("build failed"),
      {
        updatedAt: (await installedExtensionSourcesService.get(registered.id))!.updated_at,
        sourceHash: "hash-1",
        sourcePath: "/extensions/lab",
      },
    );

    expect(failed.status).toBe("reported");
    expect((await installedExtensionSourcesService.get(registered.id))?.last_error_json).toMatchObject({
      code: "extension_webview_build_failed",
      message: "build failed",
      webviewId: "pstdio.lab.view.page",
    });

    const current = async () => ({
      updatedAt: (await installedExtensionSourcesService.get(registered.id))!.updated_at,
      sourceHash: "hash-1",
      sourcePath: "/extensions/lab",
    });
    await buildService.reportWebviewBuildFailure(
      registered.id,
      "pstdio.lab.view.second",
      new Error("second failed"),
      await current(),
    );
    expect(await health(deps, registered.id)).toContain("pstdio.lab.view.page (/extensions/lab): build failed");
    expect(await health(deps, registered.id)).toContain("pstdio.lab.view.second (/extensions/lab): second failed");
    const partial = reportedSource(
      await buildService.reportWebviewBuildSuccess(registered.id, "pstdio.lab.view.second", await current()),
    );
    expect(await health(deps, registered.id)).not.toContain("second failed");
    expect(partial).toMatchObject({
      status: "error",
      last_error_json: { webviewId: "pstdio.lab.view.page", message: "build failed" },
    });

    const recovered = reportedSource(
      await buildService.reportWebviewBuildSuccess(registered.id, "pstdio.lab.view.page", await current()),
    );

    expect(recovered.status).toBe("loaded");
    expect(recovered.last_error_json).toBeNull();
    expect(recovered.loaded_revision).toBeString();
    expect(refreshCount).toBe(0);
    expect(events.filter((event) => event.table === "installed_extension_sources" && event.op === "set").length).toBe(
      5,
    );

    const rebuilt = reportedSource(
      await buildService.reportWebviewBuildSuccess(registered.id, "pstdio.lab.view.page", await current()),
    );

    expect(rebuilt.loaded_revision).toBeString();
    expect(rebuilt.loaded_revision).not.toBe(recovered.loaded_revision);
    expect(events.filter((event) => event.table === "installed_extension_sources" && event.op === "set").length).toBe(
      6,
    );
  });

  testExtensionServices("ignores webview build success for an obsolete source hash", async (deps) => {
    const { installedExtensionSourcesService } = deps;

    const eventBus = new EventBus();
    const events: { table: string; op: string; data: unknown }[] = [];
    eventBus.subscribe((event) => events.push(event));
    const buildService = createExtensionService({
      ...deps,
      eventBus,
    });

    const registered = await buildService.registerInstalledSource({
      installName: "stale-lab",
      displayName: "Stale Lab",
      extensionId: "pstdio.stale-lab",
      manifest: manifestFor("pstdio.stale-lab", "/extensions/stale-lab"),
      name: "stale-lab",
      sourceHash: "hash-1",
      sourceKind: "local_path",
      sourcePath: "/extensions/stale-lab",
    });
    await installedExtensionSourcesService.updateLoadState(registered.id, { source_hash: "hash-2" });
    const eventCount = events.length;

    const ignored = await buildService.reportWebviewBuildSuccess(registered.id, "pstdio.stale-lab.view.page", {
      updatedAt: (await installedExtensionSourcesService.get(registered.id))!.updated_at,

      sourceHash: "hash-1",
      sourcePath: "/extensions/stale-lab",
    });

    expect(ignored.status).toBe("source-changed");
    expect(await installedExtensionSourcesService.get(registered.id)).toMatchObject({
      source_hash: "hash-2",
      loaded_revision: null,
    });
    expect(events).toHaveLength(eventCount);
  });

  testExtensionServices("ignores webview build failure for an obsolete source hash", async (deps) => {
    const { installedExtensionSourcesService } = deps;

    const eventBus = new EventBus();
    const events: { table: string; op: string; data: unknown }[] = [];
    eventBus.subscribe((event) => events.push(event));
    const buildService = createExtensionService({
      ...deps,
      eventBus,
    });

    const registered = await buildService.registerInstalledSource({
      installName: "stale-failure-lab",
      displayName: "Stale Failure Lab",
      extensionId: "pstdio.stale-failure-lab",
      manifest: manifestFor("pstdio.stale-failure-lab", "/extensions/stale-failure-lab"),
      name: "stale-failure-lab",
      sourceHash: "hash-1",
      sourceKind: "local_path",
      sourcePath: "/extensions/stale-failure-lab",
    });
    await installedExtensionSourcesService.updateLoadState(registered.id, { source_hash: "hash-2" });
    const eventCount = events.length;

    const ignored = await buildService.reportWebviewBuildFailure(
      registered.id,
      "pstdio.stale-failure-lab.view.page",
      new Error("old build failed"),
      {
        updatedAt: (await installedExtensionSourcesService.get(registered.id))!.updated_at,
        sourceHash: "hash-1",
        sourcePath: "/extensions/stale-failure-lab",
      },
    );

    expect(ignored.status).toBe("source-changed");
    expect(await installedExtensionSourcesService.get(registered.id)).toMatchObject({
      status: "loaded",
      last_error_json: null,
    });
    expect(events).toHaveLength(eventCount);
  });

  testExtensionServices(
    "records build status on the built source when another source shares its install name",
    async (deps) => {
      const { installedExtensionSourcesService } = deps;

      const buildService = createExtensionService({
        ...deps,
      });
      const register = (sourcePath: string) =>
        buildService.registerInstalledSource({
          installName: "font-editor",
          displayName: "Font Editor",
          extensionId: "pstdio.font-editor",
          manifest: manifestFor("pstdio.font-editor", sourcePath),
          name: "font-editor",
          sourceHash: "hash-1",
          sourceKind: "local_path",
          sourcePath,
        });
      const workspaceCopy = await register("/workspaces/WS-4/.pstdio/extensions/font-editor");
      const projectCopy = await register("/projects/app/.pstdio/extensions/font-editor");

      const failed = await buildService.reportWebviewBuildFailure(
        projectCopy.id,
        "pstdio.font-editor.view.page",
        new Error("boom"),
        {
          updatedAt: (await installedExtensionSourcesService.get(projectCopy.id))!.updated_at,
          sourceHash: "hash-1",
          sourcePath: projectCopy.source_path,
        },
      );
      const built = reportedSource(
        await buildService.reportWebviewBuildSuccess(projectCopy.id, "pstdio.font-editor.view.page", {
          updatedAt: (await installedExtensionSourcesService.get(projectCopy.id))!.updated_at,

          sourceHash: "hash-1",
          sourcePath: projectCopy.source_path,
        }),
      );

      expect(failed.status).toBe("reported");
      expect(built.id).toBe(projectCopy.id);
      expect(built.status).toBe("loaded");
      expect(built.loaded_revision).toBeString();
      expect(await installedExtensionSourcesService.get(workspaceCopy.id)).toMatchObject({
        last_error_json: null,
        loaded_revision: null,
      });
    },
  );
});
