import { expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultLocalWorkspaceCapabilities } from "pstdio-db";
import { createLiveConnection, type LiveConnection } from "pstdio-sync/relay";
import * as mountWatcher from "../../features/extensions/artifact-mount-watch/mount-watcher";
import { loadExtensionSource } from "../../features/extensions/extension-runtime";
import { documentPeer } from "../../features/extensions/publication/document-peer.fixture";
import { createTestExtensionSource } from "../../features/extensions/test-utils/create-test-extension-source";
import { initializeProjectWorkspace } from "../../features/projects/project-folder";
import { apiLogger } from "../../lib/logger";
import { createTestApp } from "../../test-utils/create-test-app";
import * as artifactMount from "../shared-files/artifact-mount";
import { startRelayExtension } from "./extension-owner";

const waitFor = async (check: () => boolean | Promise<boolean>) => {
  const end = Date.now() + 3_000;
  while (!(await check())) {
    if (Date.now() >= end) throw new Error("Timed out waiting for relay progress");
    await Bun.sleep(10);
  }
};

const watchRecoveryPhase = (mode: string) => {
  const started = performance.now();
  return (name: string) => {
    if (mode === "recover")
      console.info(`Relay watch recovery: ${name} after ${Math.round(performance.now() - started)} ms`);
  };
};

type TestApp = Awaited<ReturnType<typeof createTestApp>>;
type RelayOwner = Awaited<ReturnType<typeof startRelayExtension>>;
type Records = Awaited<ReturnType<TestApp["deps"]["extensionStorageService"]["open"]>>["records"];

const checkWriteAccessRecovery = async (input: {
  mode: string;
  app: TestApp;
  workspaceId: string;
  folder: string;
  relay: RelayOwner;
  records: Records;
  attempts: () => number;
  writeDenials: () => number;
  watchCount: () => number;
  allowWatch: () => void;
}) => {
  const { mode, app, workspaceId, folder, relay, records } = input;
  const initiallyReadOnly = mode === "initially read-only";
  if (!initiallyReadOnly) {
    await waitFor(() => input.attempts() > 0);
    await app.deps.workspaceService.updateProviderProjection(workspaceId, {
      provider_capabilities_json: { ...defaultLocalWorkspaceCapabilities, files: "read" },
    });
  }
  await waitFor(() => input.writeDenials() === 1);
  expect(input.attempts()).toBe(initiallyReadOnly ? 0 : 1);
  if (mode === "read-only checkout") {
    // The earlier native failure would schedule a two-second repeat if writes were temporary.
    await Bun.sleep(2_100);
    expect(input.writeDenials()).toBe(1);
    expect((await relay.status()).error).toBeUndefined();
    return;
  }
  const documentsRoot = join(folder, ".pstdio/extension-storage/test.notes/documents");
  const file = join(documentsRoot, "restored-write.txt");
  if (initiallyReadOnly) {
    await waitFor(async () => !(await relay.status()).busy);
    await mkdir(documentsRoot, { recursive: true });
    await writeFile(file, "Written before the first watch");
  }
  await app.deps.workspaceService.updateProviderProjection(workspaceId, {
    provider_capabilities_json: defaultLocalWorkspaceCapabilities,
  });
  input.allowWatch();
  relay.resumeArtifactWatches?.();
  await waitFor(() => input.watchCount() === 4);
  if (!initiallyReadOnly) {
    await Bun.sleep(100);
    await writeFile(file, "External write after restoring access");
  }
  await waitFor(async () => (await records.read('["artifact-file","documents/restored-write.txt"]')).exists);
};

test.each([
  "recover",
  "cancel",
  "workspace setup",
  "checkout missing",
  "read-only checkout",
  "write access returns",
  "initially read-only",
])("documents sync while an artifact watch is unavailable (%s)", async (mode) => {
  const phase = watchRecoveryPhase(mode);
  const checkoutMissing = mode === "checkout missing";
  const root = await mkdtemp(join(tmpdir(), "relay-watch-failure-"));
  const app = await createTestApp({ storageRoot: join(root, "home") });
  phase("app ready");
  let peerReads = 0;
  const peer = documentPeer([], { onRead: () => peerReads++ });
  const controller = new AbortController();
  let relay: Awaited<ReturnType<typeof startRelayExtension>> | undefined;
  const nativeWatch = fs.watch;
  const watchMount = mountWatcher.watchArtifactMount;
  let failing = !checkoutMissing;
  let attempts = 0;
  const handles = new Set<fs.FSWatcher>();
  let registration: ReturnType<typeof spyOn<typeof fs, "watch">> | undefined;
  let paired: ReturnType<typeof spyOn<typeof mountWatcher, "watchArtifactMount">> | undefined;
  let rootRetryError: ((error: unknown) => void) | undefined;
  let pendingWorkspaceRetries = 0;
  let writeDenials = 0;
  const debug = apiLogger.debug;
  const watcherDiagnostics = spyOn(apiLogger, "debug").mockImplementation((data, message) => {
    if (data.event === "relay.artifact_watch.workspace_pending") pendingWorkspaceRetries++;
    if (data.event === "relay.artifact_watch.write_denied") writeDenials++;
    debug(data, message);
  });
  try {
    const project = await app.deps.projectService.create({ name: "Independent watch recovery" });
    const folder = join(root, "checkout");
    if (!checkoutMissing) await mkdir(folder);
    // The registered checkout is on an unavailable volume when relay starts.
    const workspace = checkoutMissing
      ? await app.deps.workspaceService.ensureDefault({
          project_id: project.id,
          root_path: folder,
          name: "Project folder",
        })
      : await initializeProjectWorkspace(
          app.deps,
          project.id,
          { provider_id: "pstdio.root", params: { path: folder } },
          async () => [],
        );
    const path = createTestExtensionSource({ root, installName: "notes", name: "notes", displayName: "Notes" });
    await writeFile(
      join(path, "extension.ts"),
      `export default { artifactMounts: [
      { id: "documents", ref: { kind: "artifact-mount", id: "documents" }, path: "documents", label: "Documents" },
      { id: "other", ref: { kind: "artifact-mount", id: "other" }, path: "other", label: "Other" }
    ] };`,
    );
    const source = await loadExtensionSource(path);
    await app.deps.extensionService.enableInstalledSourceForProject({
      projectId: project.id,
      sourcePath: path,
      extensionId: source.metadata.id,
      installName: "notes",
      name: "notes",
      displayName: "Notes",
      manifest: source.manifest,
      version: "0.0.0",
    });
    const snapshot = await app.deps.extensionRuntimeCatalog.get(project.id);
    phase("workspace and extension ready");
    const owner = { workbenchId: project.id, extensionId: source.metadata.id };
    const { records } = await app.deps.extensionStorageService.open({ owner });
    await records.commit({
      operationId: "initial",
      edits: [{ recordId: "note", replace: "Saved despite failed watch" }],
    });
    // Exercise the real paired-watch failure and partial-handle cleanup on every host.
    paired = spyOn(mountWatcher, "watchArtifactMount").mockImplementation((input) => {
      if (input.root.endsWith("documents")) rootRetryError = input.onRootRetryError;
      return watchMount({ ...input, platform: "darwin" });
    });
    registration = spyOn(fs, "watch").mockImplementation(((...args: [fs.PathLike, unknown?, unknown?]) => {
      const [path, options] = args;
      if (typeof path !== "string" || !path.includes(join("test.notes", "")))
        return Reflect.apply(nativeWatch, fs, args);
      if (
        path.endsWith("documents") &&
        options &&
        typeof options === "object" &&
        "recursive" in options &&
        options.recursive === false
      ) {
        attempts++;
        if (failing) throw Object.assign(new Error("Native flat watch unavailable"), { code: "ENOSPC" });
      }
      const handle = Reflect.apply(nativeWatch, fs, args);
      handles.add(handle);
      handle.once("close", () => handles.delete(handle));
      return handle;
    }) as typeof fs.watch);
    const initiallyReadOnly = mode === "initially read-only";
    if (initiallyReadOnly) {
      await app.deps.workspaceService.updateProviderProjection(workspace.id, {
        provider_capabilities_json: { ...defaultLocalWorkspaceCapabilities, files: "read" },
      });
    }
    relay = await startRelayExtension({
      config: {
        accountId: "owner",
        workbenchId: project.id,
        environmentId: "device",
        managerOrigin: peer.origin,
        relayOrigin: peer.origin,
        renewalGrant: "fixture",
      },
      source: snapshot.enabledSources[0]!,
      snapshot,
      deps: app.deps,
      signal: controller.signal,
      contextKey: "fixture",
      statusChanged: () => {},
      access: async () => ({ token: "fixture", expiresAt: new Date(Date.now() + 60_000).toISOString() }),
    });
    await waitFor(async () => (await records.outcome("initial"))?.state === "synced");
    phase("initial record synced");
    if (["read-only checkout", "write access returns", "initially read-only"].includes(mode)) {
      await checkWriteAccessRecovery({
        mode,
        app,
        workspaceId: workspace.id,
        folder,
        relay,
        records,
        attempts: () => attempts,
        writeDenials: () => writeDenials,
        watchCount: () => handles.size,
        allowWatch: () => {
          failing = false;
        },
      });
      return;
    }
    const workspaceSetup = mode === "workspace setup";
    if (checkoutMissing) {
      // Let the first scheduled retry pass while the registered path is absent.
      await Bun.sleep(1_200);
      expect(attempts).toBe(0);
      expect(handles.size).toBe(0);
      expect(fs.existsSync(folder)).toBe(false);
      await mkdir(folder);
      await waitFor(() => handles.size === 4);
    } else {
      await waitFor(() => attempts > 0);
      if (workspaceSetup) {
        try {
          await app.deps.workspaceService.setInitializing(workspace.id, true);
          await waitFor(() => pendingWorkspaceRetries === 1);
          expect(attempts).toBe(1);
        } finally {
          await app.deps.workspaceService.setInitializing(workspace.id, false);
        }
        failing = false;
        await waitFor(() => handles.size === 4);
      } else {
        await waitFor(() => attempts >= 2);
        phase("failed watch retried");
        expect(failing).toBe(true);
        await waitFor(() => handles.size === 2);
      }
    }
    expect((await relay.status()).error).toBeUndefined();
    await records.commit({ operationId: "while-failing", edits: [{ recordId: "note", replace: "Still syncing" }] });
    relay.wake();
    await waitFor(async () => (await records.outcome("while-failing"))?.state === "synced");
    phase("record synced while watch was down");
    if (mode !== "cancel") {
      const documentsRoot = join(folder, ".pstdio/extension-storage/test.notes/documents");
      await writeFile(join(documentsRoot, "gap.txt"), "Saved before recovery");
      failing = false;
      await waitFor(() => handles.size === 4);
      phase("watch handles recovered");
      await waitFor(async () => (await records.read('["artifact-file","documents/gap.txt"]')).exists);
      await Bun.sleep(100);
      await writeFile(join(documentsRoot, "outside.txt"), "External save");
      await waitFor(async () => (await records.read('["artifact-file","documents/outside.txt"]')).exists);
      phase("gap file and external write recorded");
      if (mode === "recover") {
        await Bun.sleep(1_100);
        await waitFor(async () => !(await relay!.status()).busy);
        const beforeErrors = peerReads;
        expect(rootRetryError).toBeDefined();
        rootRetryError?.(new Error("Still waiting for native root registration"));
        await Bun.sleep(100);
        rootRetryError?.(new Error("Still waiting for native root registration"));
        await Bun.sleep(100);
        expect(peerReads).toBe(beforeErrors);
        phase("repeated watch errors stayed local");
      }
    }
    // Parent cancellation owns timers and handles even without an explicit close call.
    controller.abort();
    await relay.done;
    await waitFor(() => handles.size === 0);
    phase("parent cancellation released handles");
    const stoppedAttempts = attempts;
    // The second failed open schedules a two-second retry.
    await Bun.sleep(mode === "cancel" ? 2_100 : 100);
    expect(attempts).toBe(stoppedAttempts);
  } finally {
    relay?.close();
    controller.abort();
    await relay?.done;
    watcherDiagnostics.mockRestore();
    registration?.mockRestore();
    paired?.mockRestore();
    await app.close();
    await peer.close();
    await rm(root, { recursive: true, force: true });
    phase("fixture cleaned up");
  }
}, 10_000);

const checkRenewal = async (_description: string, scenario: "full" | "limited" | "replacement") => {
  const incompleteWatch = scenario === "limited";
  const root = await mkdtemp(join(tmpdir(), "relay-renewal-files-"));
  const app = await createTestApp({ storageRoot: join(root, "home") });
  const peer = documentPeer();
  const controller = new AbortController();
  let relay: RelayOwner | undefined;
  let live: LiveConnection | undefined;
  let refreshes = 0;
  const reports: { paths: string[]; matches: boolean }[] = [];
  let watchSpy: ReturnType<typeof spyOn<typeof mountWatcher, "watchArtifactMount">> | undefined;
  let folderLimitFlushed = false;
  const createMount = artifactMount.createSharedArtifactMount;
  const mounts = spyOn(artifactMount, "createSharedArtifactMount").mockImplementation((...args) => {
    const mount = createMount(...args);
    return {
      ...mount,
      matchesImport: async (paths: string[]) => {
        const matches = await mount.matchesImport(paths);
        reports.push({ paths, matches });
        return matches;
      },
      refresh: () => {
        refreshes++;
        return mount.refresh();
      },
    };
  });
  try {
    const project = await app.deps.projectService.create({ name: "Renewal without file changes" });
    const folder = join(root, "checkout");
    await mkdir(folder);
    await initializeProjectWorkspace(
      app.deps,
      project.id,
      { provider_id: "pstdio.root", params: { path: folder } },
      async () => [],
    );
    const path = createTestExtensionSource({ root, installName: "notes", name: "notes", displayName: "Notes" });
    await writeFile(
      join(path, "extension.ts"),
      `export default { artifactMounts: [
      { id: "documents", ref: { kind: "artifact-mount", id: "documents" }, path: "documents", label: "Documents" }
    ] };`,
    );
    const source = await loadExtensionSource(path);
    await app.deps.extensionService.enableInstalledSourceForProject({
      projectId: project.id,
      sourcePath: path,
      extensionId: source.metadata.id,
      installName: "notes",
      name: "notes",
      displayName: "Notes",
      manifest: source.manifest,
      version: "0.0.0",
    });
    const documentsRoot = join(folder, ".pstdio/extension-storage/test.notes/documents");
    await mkdir(documentsRoot, { recursive: true });
    await writeFile(join(documentsRoot, "saved.txt"), "Saved before the renewal");
    const snapshot = await app.deps.extensionRuntimeCatalog.get(project.id);
    const { records } = await app.deps.extensionStorageService.open({
      owner: { workbenchId: project.id, extensionId: source.metadata.id },
    });
    const dir = join(documentsRoot, "dir");
    const child = () => records.read('["artifact-file","documents/dir/child.txt"]');
    let watchingDocuments = false;
    if (scenario === "replacement") {
      const watchMount = mountWatcher.watchArtifactMount;
      watchSpy = spyOn(mountWatcher, "watchArtifactMount").mockImplementation((input) => {
        // Use only the real tree watcher so a second macOS root watch cannot report dir later.
        const handle = watchMount({ ...input, platform: "linux" });
        watchingDocuments = true;
        return handle;
      });
    }
    const unwatchedFolder = join(documentsRoot, "unwatched");
    if (incompleteWatch) {
      await mkdir(unwatchedFolder);
      const watchMount = mountWatcher.watchArtifactMount;
      watchSpy = spyOn(mountWatcher, "watchArtifactMount").mockImplementation((input) =>
        watchMount({
          ...input,
          maxFolders: 1,
          onChange: (paths) => {
            input.onChange(paths);
            folderLimitFlushed = true;
          },
          watch: (path, listener, onError) => {
            const handle = fs.watch(path, { recursive: false }, listener);
            handle.on("error", onError);
            return handle;
          },
        }),
      );
    }
    let keepRenewing = true;
    let readyCount = 0;
    live = createLiveConnection({
      origin: peer.origin,
      projectId: project.id,
      signal: controller.signal,
      access: async () => ({
        token: "fixture",
        expiresAt: new Date(Date.now() + (keepRenewing ? 1_500 : 60_000)).toISOString(),
      }),
    });
    live.listen((event) => {
      if (event.type === "ready") readyCount++;
    });
    relay = await startRelayExtension({
      live,
      config: {
        accountId: "owner",
        workbenchId: project.id,
        environmentId: "device",
        managerOrigin: peer.origin,
        relayOrigin: peer.origin,
        renewalGrant: "fixture",
      },
      source: snapshot.enabledSources[0]!,
      snapshot,
      deps: app.deps,
      signal: controller.signal,
      contextKey: "fixture",
      statusChanged: () => {},
      access: async () => ({ token: "fixture", expiresAt: new Date(Date.now() + 60_000).toISOString() }),
    });
    await waitFor(async () => (await records.read('["artifact-file","documents/saved.txt"]')).exists);
    await waitFor(async () => !(await relay!.status()).busy);
    if (incompleteWatch) {
      // Allow the folder-limit notification to finish before writing below the watched root.
      await waitFor(() => folderLimitFlushed);
      await waitFor(async () => !(await relay!.status()).busy);
      await writeFile(join(unwatchedFolder, "changed.txt"), "Written outside watch coverage");
    }
    if (scenario === "replacement") {
      await waitFor(() => watchingDocuments);
      await mkdir(dir);
      await writeFile(join(dir, "child.txt"), "Original");
      await waitFor(() => reports.some(({ paths }) => paths.includes("dir")));
      await waitFor(async () => (await child()).exists);
      await waitFor(async () => !(await relay!.status()).busy);
    }
    const settledRefreshes = refreshes;
    const settledConnections = readyCount;
    keepRenewing = false;
    await waitFor(async () => {
      const status = await relay!.status();
      return readyCount > settledConnections && status.connected && !status.busy;
    });
    if (scenario === "replacement") {
      expect(await child()).toMatchObject({ exists: true, deleted: false });
      reports.length = 0;
      await writeFile(join(dir, "child.txt"), "Original");
      await waitFor(() => reports.some(({ paths }) => paths.includes("dir/child.txt")));
      expect(refreshes).toBe(settledRefreshes);
      expect(reports.some(({ matches }) => !matches)).toBe(false);

      // Replace the directory before the watcher flushes, without touching its children.
      fs.renameSync(dir, join(root, "moved"));
      fs.mkdirSync(dir);
      await waitFor(async () => (await child()).deleted === true);
      expect(refreshes).toBeGreaterThan(settledRefreshes);
      return;
    }
    if (incompleteWatch) {
      expect((await records.read('["artifact-file","documents/unwatched/changed.txt"]')).exists).toBe(true);
    } else {
      expect(refreshes).toBe(settledRefreshes);
      await writeFile(join(documentsRoot, "after-renewal.txt"), "Written after the renewal");
      await waitFor(async () => (await records.read('["artifact-file","documents/after-renewal.txt"]')).exists);
    }
  } finally {
    watchSpy?.mockRestore();
    mounts.mockRestore();
    relay?.close();
    controller.abort();
    await Promise.all([relay?.done, live?.done]);
    await app.close();
    await peer.close();
    await rm(root, { recursive: true, force: true });
  }
};

test.each([
  ["skips unchanged mounts with full watch coverage", "full"],
  ["publishes changes in unwatched folders", "limited"],
  ["keeps watching for directory replacements", "replacement"],
] as const)("access renewal %s", checkRenewal, 15_000);
