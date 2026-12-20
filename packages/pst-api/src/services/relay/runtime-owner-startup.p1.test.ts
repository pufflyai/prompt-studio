import { expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadExtensionSource } from "../../features/extensions/extension-runtime";
import { documentPeer } from "../../features/extensions/publication/document-peer.fixture";
import { createTestExtensionSource } from "../../features/extensions/test-utils/create-test-extension-source";
import { initializeProjectWorkspace } from "../../features/projects/project-folder";
import { createTestApp } from "../../test-utils/create-test-app";
import * as coreRecords from "./core-records";
import * as extensionOwner from "./extension-owner";
import { legacyProjectInfo } from "./legacy-project-info";
import { startRelayRuntime } from "./runtime";

test("a blocked extension start does not hold up another extension's Cloud saves", async () => {
  const root = await mkdtemp(join(tmpdir(), "cloud-owner-startup-"));
  const app = await createTestApp({ storageRoot: join(root, "home") });
  const peer = documentPeer();
  const stalledPeer = documentPeer();
  const releaseCatalog = Promise.withResolvers<void>();
  const releaseFolder = Promise.withResolvers<void>();
  const folderRequested = Promise.withResolvers<void>();
  let runtime: Awaited<ReturnType<typeof startRelayRuntime>> | undefined;
  let updating: Promise<void> | undefined;
  const startExtension = extensionOwner.startRelayExtension;
  let start: ReturnType<typeof spyOn<typeof extensionOwner, "startRelayExtension">> | undefined;
  const startReader = coreRecords.startCoreRecordSync;
  const readers = spyOn(coreRecords, "startCoreRecordSync");
  const liveReaders = new Set<string>();
  const lateOwner = "test.late-owner";
  const lateReader = Promise.withResolvers<void>();
  let lateStarts = 0;
  let blocked = false;
  try {
    const project = await app.deps.projectService.create({ name: "Independent downloads" });
    // This fixture has a complete owner list. Avoid downloading the whole legacy catalog.
    await legacyProjectInfo(app.deps).write(project.id, { name: project.name, dataOwnerInventoryComplete: true });
    const stalled = await app.deps.projectService.create({ name: "Blocked catalog" });
    await legacyProjectInfo(app.deps).write(stalled.id, { name: stalled.name, dataOwnerInventoryComplete: true });
    const folder = join(root, "checkout");
    await mkdir(folder);
    await initializeProjectWorkspace(
      app.deps,
      project.id,
      { provider_id: "pstdio.root", params: { path: folder } },
      async () => [],
    );
    for (const name of ["slow-notes", "independent-notes", "blocked-notes", "disabled-notes"]) {
      const path = createTestExtensionSource({ root, installName: name, name, displayName: name });
      const source = await loadExtensionSource(path);
      await app.deps.extensionService.enableInstalledSourceForProject({
        projectId: name === "blocked-notes" ? stalled.id : project.id,
        sourcePath: path,
        extensionId: source.metadata.id,
        installName: name,
        name,
        displayName: name,
        manifest: source.manifest,
        version: "0.0.0",
      });
    }
    const disabled = (await app.deps.extensionService.listProjectExtensionInstances(project.id)).find(
      ({ installedSource }) => installedSource.install_name === "disabled-notes",
    )!;
    const disabledId = disabled.installedSource.extension_id;
    const saved = await app.deps.extensionStorageService.open({
      owner: { workbenchId: project.id, extensionId: disabledId },
    });
    await saved.records.commit({ operationId: "before-sync", edits: [{ recordId: "local", replace: "Unsent" }] });
    await app.deps.extensionService.setProjectExtensionEnabled(disabled.instance.id, false);
    const snapshot = await app.deps.extensionRuntimeCatalog.get(project.id);
    expect(snapshot.enabledSources).toHaveLength(2);
    const slow = snapshot.enabledSources[1]!.installedSource.extension_id;
    const independent = snapshot.enabledSources[0]!.installedSource.extension_id;
    const environmentId = (await app.deps.environmentService.get()).environmentId;
    const prior = await app.deps.accountService.status();
    app.deps.accountService.status = async () => ({
      ...prior,
      login: { accountId: "owner", deviceId: environmentId, managerOrigin: peer.origin, relayOrigin: peer.origin },
      cloudProjects: [project.id, stalled.id],
      cloudProjectsLoaded: true,
    });
    app.deps.accountService.devices = async () => [];
    const { records } = await app.deps.extensionStorageService.open({
      owner: { workbenchId: project.id, extensionId: independent },
    });
    await records.commit({ operationId: "independent", edits: [{ recordId: "note", replace: "Saved independently" }] });
    expect((await records.outcome("independent"))?.state).toBe("saved-locally");
    // Exercise discovery order changing after the earlier catalog read.
    const getCatalog = app.deps.extensionRuntimeCatalog.get.bind(app.deps.extensionRuntimeCatalog);
    app.deps.extensionRuntimeCatalog.get = async (...args) => {
      if (args[0] === stalled.id) await releaseCatalog.promise;
      const current = await getCatalog(...args);
      return { ...current, enabledSources: [...current.enabledSources].reverse() };
    };
    readers.mockImplementation((input) => {
      const reader = startReader(input);
      if (input.ownerId === lateOwner) {
        lateStarts++;
        lateReader.resolve();
      }
      if (input.ownerId !== slow) return reader;
      liveReaders.add(slow);
      return {
        ...reader,
        close: () => {
          liveReaders.delete(slow);
          reader.close();
        },
      };
    });
    runtime = await startRelayRuntime({ deps: app.deps });
    start = spyOn(extensionOwner, "startRelayExtension").mockImplementation(async (input) => {
      // Delay one identified owner at its entry, before its folder preparation.
      // Counting shared workspace lookups can instead delay the independent owner.
      if (input.source.installedSource.extension_id === slow) {
        blocked = true;
        folderRequested.resolve();
        await releaseFolder.promise;
        blocked = false;
      }
      return startExtension(input);
    });
    updating = runtime.update([
      {
        accountId: "owner",
        workbenchId: stalled.id,
        environmentId,
        managerOrigin: peer.origin,
        relayOrigin: stalledPeer.origin,
        renewalGrant: "fixture",
      },
      {
        accountId: "owner",
        workbenchId: project.id,
        environmentId,
        managerOrigin: peer.origin,
        relayOrigin: peer.origin,
        renewalGrant: "fixture",
      },
    ]);
    await Promise.race([folderRequested.promise, Bun.sleep(2000)]);
    expect(blocked).toBe(true);
    expect(liveReaders.has(slow)).toBe(true);
    await runtime.retry(project.id);
    expect(liveReaders.has(slow)).toBe(true);
    const end = Date.now() + 3000;
    while ((await records.outcome("independent"))?.state !== "synced" && Date.now() < end) await Bun.sleep(10);
    expect((await records.outcome("independent"))?.state).toBe("synced");
    expect(blocked).toBe(true);
    // Download-only recovery cannot certify uploads from an enabled but unavailable tool.
    const deadline = Date.now() + 3000;
    let status = await runtime.status(stalled.id);
    // The local copy can be ready just before the last owner finishes its initial pass.
    while ((!status.offlineReady || status.state === "first-download-incomplete") && Date.now() < deadline) {
      await Bun.sleep(20);
      status = await runtime.status(stalled.id);
    }
    expect({
      offlineReady: status.offlineReady,
      state: status.state,
      incomplete: status.sources?.filter((source) => !source.downloaded).map((source) => [source.id, source.error]),
    }).toEqual({ offlineReady: true, state: "waiting-to-sync", incomplete: [] });
    // A refresh can discover another owner while the previous catalog lookup is still blocked.
    await legacyProjectInfo(app.deps).write(stalled.id, { dataOwners: [lateOwner] });
    await runtime.retry(stalled.id);
    await lateReader.promise;
    releaseCatalog.resolve();
    releaseFolder.resolve();
    const activated = Date.now() + 2000;
    while (liveReaders.has(slow) && Date.now() < activated) await Bun.sleep(10);
    expect(liveReaders.has(slow)).toBe(false);
    expect((await legacyProjectInfo(app.deps).read(project.id)).dataOwners).toContain(disabledId);
    expect((await runtime.status(project.id)).sources?.find(({ id }) => id === disabledId)?.pending).toBe(true);
    // A subsequent sync can start between two status reads. Assert the snapshot that ended the wait.
    const until = Date.now() + 3000;
    status = await runtime.status(stalled.id);
    while (!status.sources?.find(({ id }) => id === lateOwner)?.downloaded && Date.now() < until) {
      await Bun.sleep(10);
      status = await runtime.status(stalled.id);
    }
    expect(status.sources?.find(({ id }) => id === lateOwner)?.downloaded).toBe(true);
    expect(lateStarts).toBe(1);
  } finally {
    releaseCatalog.resolve();
    releaseFolder.resolve();
    start?.mockRestore();
    readers.mockRestore();
    await updating;
    await runtime?.close();
    await app.close();
    await peer.close();
    await stalledPeer.close();
    await rm(root, { recursive: true, force: true });
  }
}, 15000);
