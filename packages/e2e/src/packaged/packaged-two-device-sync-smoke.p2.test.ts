import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { chromium } from "@playwright/test";
import { createClient } from "@pstdio/sdk/client";
import type { ProjectSyncState, StorageRecord } from "@pstdio/sdk/extensions";
import { createSyncSpace } from "pstdio-sync/encryption";
import { coreOwnerId, projectInfoDocumentId } from "pstdio-sync/records";
import { e2eExtension } from "../default-extensions";
import { folderProjectInput } from "../helpers/folder-project";
import { waitForDefaultExtensions } from "../scripts/default-extensions-readiness";
import { logTestPhase } from "../scripts/log-test-phase";
import { PACKAGED_DASHBOARD_BROWSER } from "./packaged-chromium";
import { openCloudProjectInPicker, reopenPreparedProjectOffline } from "./packaged-cloud-project-picker";
import { startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { writeSharedNotesExtension } from "./packaged-shared-notes-extension.fixture";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";
import { createPackagedSyncPeer, packagedProjectKey } from "./packaged-sync-relay.fixture";

const waitFor = async (condition: () => Promise<boolean> | boolean) => {
  while (!(await condition())) await Bun.sleep(25);
};

// Settle every in-flight mutation before a failure lets the fixture stop its hosts.
const finishMutations = async (operations: Promise<unknown>[]) => {
  const results = await Promise.allSettled(operations);
  const failures = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
  if (failures.length) throw new AggregateError(failures, "Could not prepare shared Cloud data");
};

const writeCertificate = (root: string) => {
  const key = join(root, "peer-key.pem");
  const cert = join(root, "peer-cert.pem");
  const subject = ["-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost"];
  const options = ["-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1"];
  expect(Bun.spawnSync(["openssl", "req", ...options, ...subject]).exitCode).toBe(0);
  return { key, cert };
};

const startSyncPeer = (root: string) => {
  const tls = writeCertificate(root);
  return { peer: createPackagedSyncPeer({ key: Bun.file(tls.key), cert: Bun.file(tls.cert) }), cert: tls.cert };
};

// Only the receiving device hosts the real Cloud UI; both devices run the same native sync workload.
const deviceEnvironments = (source: string, cert: string) => {
  const notes = { source, installName: "shared-notes" };
  const common = { PSTDIO_EXTENSION_WEBVIEW_BUILDS: "1", NODE_EXTRA_CA_CERTS: cert };
  return {
    first: { ...common, PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify([notes]) },
    second: { ...common, PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify([notes, e2eExtension("pstdio-cloud")]) },
  };
};

const startDevice = async (root: string, env: Record<string, string>) => {
  await mkdir(root, { recursive: true });
  const host = await startPackagedServe(root, env);
  const client = createClient({ baseUrl: host.baseUrl, token: host.descriptor.token });
  const command = async <T>(projectId: string, id: string, params: unknown = {}) => {
    const response = await fetch(
      `${host.baseUrl}/v1/projects/${projectId}/extensions/commands/example.shared-notes.command.${id}/execute`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${host.descriptor.token}`, "content-type": "application/json" },
        body: JSON.stringify({ params }),
      },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { outcome: { ok: boolean; value: T } };
    expect(body.outcome.ok).toBe(true);
    return body.outcome.value;
  };
  const state = async (projectId: string) => (await client.account.projectSyncStatus(projectId)).state;
  const reach = (projectId: string, expected: ProjectSyncState) =>
    waitFor(async () => (await state(projectId)) === expected);
  return { host, client, command, state, reach };
};

const startPickerDevices = async <T>(
  root: string,
  env: ReturnType<typeof deviceEnvironments>,
  repository: Promise<{ remote: string; checkout: string }>,
  prepare: (
    first: Awaited<ReturnType<typeof startDevice>>,
    repository: { remote: string; checkout: string },
  ) => Promise<T>,
) => {
  // The source device can prepare its project while the other cold starts finish.
  const startingFirst = startDevice(join(root, "first"), env.first);
  const [first, second, browser, prepared, checkout] = await Promise.allSettled([
    startingFirst,
    startDevice(join(root, "second"), env.second),
    chromium.launch(PACKAGED_DASHBOARD_BROWSER),
    Promise.all([startingFirst, repository]).then(([device, checkout]) => prepare(device, checkout)),
    repository,
  ]);
  if (
    first.status === "rejected" ||
    second.status === "rejected" ||
    browser.status === "rejected" ||
    prepared.status === "rejected" ||
    checkout.status === "rejected"
  ) {
    const cleanup = await Promise.allSettled([
      first.status === "fulfilled" ? stopProcess(first.value.host.child) : undefined,
      second.status === "fulfilled" ? stopProcess(second.value.host.child) : undefined,
      browser.status === "fulfilled" ? browser.value.close() : undefined,
    ]);
    throw new AggregateError(
      [first, second, browser, prepared, checkout, ...cleanup].flatMap((result) =>
        result.status === "rejected" ? [result.reason] : [],
      ),
      "Could not start the Cloud picker devices and browser",
    );
  }
  return { first: first.value, second: second.value, browser: browser.value, prepared: prepared.value };
};

const signIn = async (device: Awaited<ReturnType<typeof startDevice>>, origin: string) => {
  const login = await device.client.account.login(origin);
  const url = new URL(login.url);
  const callback = new URL(url.searchParams.get("callback")!);
  callback.searchParams.set("state", url.searchParams.get("state")!);
  callback.searchParams.set("code", "one-use");
  expect((await fetch(callback)).status).toBe(200);
};

const git = async (cwd: string, ...args: string[]) => {
  const child = Bun.spawn(["git", ...args], { cwd, stdout: "ignore", stderr: "ignore" });
  expect(await child.exited).toBe(0);
};

// A repository with one commit, served from a local path like any git remote.
const writeRepository = async (path: string) => {
  await mkdir(path);
  await git(path, "init", "-q");
  await Bun.write(join(path, "README.md"), "Shared notes");
  await git(path, "add", ".");
  await git(path, "-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "-qm", "first");
};

const prepareRepository = async (root: string) => {
  const remote = join(root, "origin");
  const checkout = join(root, "first-checkout");
  await writeRepository(remote);
  await git(root, "clone", "-q", remote, checkout);
  return { remote, checkout };
};

const write = (device: Awaited<ReturnType<typeof startDevice>>, projectId: string, field: string, value: string) =>
  device.command<Record<string, StorageRecord>>(projectId, "read").then((records) =>
    device.command(projectId, "commit", {
      group: { operationId: `${field}-${value}`, edits: [{ recordId: records[field]!.recordId, replace: value }] },
    }),
  );

const retireDeviceHome = async (child: Parameters<typeof stopProcess>[0], home: string, failures: unknown[]) => {
  try {
    await stopProcess(child);
    await rm(home, { recursive: true, force: true });
  } catch (error) {
    failures.push(error);
  }
};

// Two real hosts, synchronization and browser preparation share this whole-case allowance.
const TWO_DEVICE_TEST_TIMEOUT = 180_000;

// The picker's second device keeps its own log with the run's evidence: another test reuses the "second" home name.
const pickerSecondLog = (root: string) =>
  join(import.meta.dirname, "../../test-results/packaged-runtime", `picker-second-${basename(root)}.jsonl`);

const waitForPreparedProject = (device: Awaited<ReturnType<typeof startDevice>>, projectId: string) =>
  waitFor(async () => {
    const page = await device.client.workspaces.query(projectId);
    const workspace = page.items.find((item) => item.isDefault && !item.device);
    if (workspace?.setupError) throw new Error(workspace.setupError);
    if (workspace && ["failed", "provider_missing"].includes(workspace.providerState ?? ""))
      throw new Error("Project folder preparation failed");
    const ready =
      workspace &&
      !workspace.initializing &&
      (workspace.providerState ?? "ready") === "ready" &&
      workspace.executionKind === "local" &&
      Boolean(workspace.rootPath);
    if (!ready) return false;
    const sync = await device.client.account.projectSyncStatus(projectId);
    return sync.state === "synced" && sync.offlineReady;
  });

setupPackagedSmokeTests();
test(
  "a new device opens its cloud project from the picker, prepares its folder, and restores shared files",
  async () => {
    const startedAt = Date.now();
    const phase = (name: string) => logTestPhase(`Cloud project opening: ${name} (+${Date.now() - startedAt}ms)`);
    const root = await mkdtemp(join(tmpdir(), "packaged-two-device-sync-"));
    const { peer, cert } = startSyncPeer(root);
    let devices: Awaited<ReturnType<typeof startPickerDevices>> | undefined;
    let picker: Awaited<ReturnType<typeof openCloudProjectInPicker>> | undefined;
    const failures: unknown[] = [];
    let firstHomeCleanup: Promise<void> | undefined;
    try {
      const source = await writeSharedNotesExtension(root);
      const env = deviceEnvironments(source, cert);
      const secondLog = pickerSecondLog(root);
      Object.assign(env.second, { PSTDIO_LOG_PATH: secondLog });
      const started = await startPickerDevices(root, env, prepareRepository(root), async (first, repository) => {
        phase("first device and checkout ready");
        const project = await first.client.projects.create(
          folderProjectInput({ name: "Shared notes" }, repository.checkout),
        );
        // These independent records, files and account login can prepare together after the cold start.
        await finishMutations([
          first.command(project.id, "offline-collection", { action: "seed" }),
          write(first, project.id, "note", "written on the first device"),
          first.command(project.id, "write-file", { path: "note.md", content: "# Shared note" }),
          first.command(project.id, "write-file", { path: "artifact.html", content: "<h1>Shared artifact</h1>" }),
          signIn(first, peer.origin),
        ]);
        phase("source files saved and account signed in");
        await first.client.account.syncProject(project.id);
        await first.reach(project.id, "synced");
        phase("source project synced");
        return { project, remote: repository.remote };
      });
      devices = started;
      const { first, browser, prepared } = started;
      const { project, remote } = prepared;
      let { second } = started;
      phase("devices, browser and source project ready");

      // A new device reads the project's info before anything else. Let it read that one document and none
      // of the project's data yet. The first device may still be reading, so name the document by its relay ID,
      // which every device derives from the project key the peer hands out.
      const space = await createSyncSpace({ projectId: project.id, spaceOwner: null, keys: [packagedProjectKey] });
      const info = await space.documentId(JSON.stringify([coreOwnerId, projectInfoDocumentId]));
      peer.failReads((documentId) => documentId !== info);
      await signIn(second, peer.origin);
      await waitFor(async () => (await second.client.projects.query()).items.some((item) => item.id === project.id));
      expect((await second.client.projects.get(project.id)).name).toBe("Shared notes");
      await waitFor(async () => (await second.client.projects.folder(project.id)).gitRemote === remote);
      expect((await second.client.projects.folder(project.id)).path).toBeNull();
      await waitFor(() => peer.failedReads() > 0);
      await second.reach(project.id, "first-download-incomplete");
      expect(await second.client.account.projectSyncStatus(project.id)).toMatchObject({
        state: "first-download-incomplete",
        offlineReady: false,
      });
      phase("new device waiting for download");
      const prematureOpen = await fetch(`${second.host.baseUrl}/v1/projects/${project.id}/open`, {
        method: "POST",
        headers: { authorization: `Bearer ${second.host.descriptor.token}` },
      });
      expect(prematureOpen.status).toBe(400);
      expect((await second.client.projects.folder(project.id)).path).toBeNull();
      // Keep two choices in the picker so opening the cloud project is an explicit user action.
      const local = join(root, "second-local");
      await mkdir(local);
      await second.client.projects.create(folderProjectInput({ name: "Local scratchpad" }, local));
      phase("local picker choice created");
      // The Cloud status item belongs to a default tool; open the browser once the device has installed it.
      await waitForDefaultExtensions(second.host.child, secondLog);
      phase("new device default tools installed");
      picker = await openCloudProjectInPicker({
        browser,
        baseUrl: second.host.baseUrl,
        token: second.host.descriptor.token,
        projectId: project.id,
        name: project.name,
      });
      phase("project selected in browser");

      // Losing the connection never turns an incomplete download into a ready one.
      await peer.stop();
      await first.reach(project.id, "offline");
      expect(await first.client.account.projectSyncStatus(project.id)).toMatchObject({
        state: "offline",
        offlineReady: true,
      });
      expect(await second.client.account.projectSyncStatus(project.id)).toMatchObject({
        state: "first-download-incomplete",
        offlineReady: false,
      });

      // Restoring the peer lets automatic sync finish the download without a manual retry.
      peer.failReads(false);
      peer.restart();
      phase("peer restored");
      await Promise.all([first.reach(project.id, "synced"), second.reach(project.id, "synced")]);
      // With the data downloaded, the new device asks where the project's files go; the remote is cloned there.
      const chosenFolder = join(root, "second-chosen", "Shared notes");
      await picker.chooseFolder(chosenFolder);
      // Relay sync can finish before background folder setup and its replacement owner's download.
      await waitForPreparedProject(second, project.id);
      await picker.ready();
      phase("project folder prepared");
      expect((await second.command<Record<string, StorageRecord>>(project.id, "read")).note?.value).toBe(
        "written on the first device",
      );

      expect(await second.command(project.id, "offline-collection", { action: "read" })).toMatchObject({
        value: { title: "Original", track: "api" },
      });
      phase("downloaded records read");
      const folderAfterSelection = await second.client.projects.folder(project.id);
      expect(folderAfterSelection.path).toBe(await realpath(chosenFolder));
      const files = join(folderAfterSelection.path!, ".pstdio/extension-storage/example.shared-notes/documents");
      expect(await Bun.file(join(files, "note.md")).text()).toBe("# Shared note");
      expect(await Bun.file(join(files, "artifact.html")).text()).toBe("<h1>Shared artifact</h1>");
      phase("downloaded files read");
      await second.command(project.id, "write-file", { path: "new-note.md", content: "Written on the new machine" });
      phase("new file written on second");
      await waitFor(async () => {
        try {
          return (
            (await first.command<string>(project.id, "read-file", { path: "new-note.md" })) ===
            "Written on the new machine"
          );
        } catch {
          return false;
        }
      });
      phase("new file reached first");
      expect((await second.client.projects.open(project.id)).root_path).toBe(folderAfterSelection.path);
      await second.reach(project.id, "synced");

      // Making the project local is account-wide. The second device learns it on its next account refresh,
      // which a project change starts at once.
      await first.client.account.stopProjectSync(project.id);
      await second.client.projects.update(project.id, { name: "Shared notes (local)" });
      await Promise.all([first.reach(project.id, "local"), second.reach(project.id, "local")]);
      phase("both devices local");
      await finishMutations([
        ...(
          [
            [first, "left"],
            [second, "right"],
          ] as const
        ).map(async ([device, action]) =>
          expect(await device.command(project.id, "offline-collection", { action })).toMatchObject({ saved: true }),
        ),
        write(first, project.id, "note", "edited on the first device while local"),
        write(second, project.id, "caption", "edited on the second device while local"),
      ]);

      await first.client.account.syncProject(project.id);
      phase("first syncProject returned");
      await second.client.projects.update(project.id, { name: "Shared notes" });
      phase("second project refreshed");
      await Promise.all([first.reach(project.id, "synced"), second.reach(project.id, "synced")]);
      phase("both devices resynced");
      const merged = async (device: typeof first) => {
        const records = await device.command<Record<string, StorageRecord>>(project.id, "read");
        return [records.note?.value, records.caption?.value];
      };
      const expected = ["edited on the first device while local", "edited on the second device while local"];
      await Promise.all(
        [first, second].map((device) => waitFor(async () => Bun.deepEquals(await merged(device), expected))),
      );

      await Promise.all(
        [first, second].map((device) =>
          waitFor(async () => {
            const { value } = await device.command<{ value: { title: string; track: string; updatedAt: string } }>(
              project.id,
              "offline-collection",
              { action: "read" },
            );
            return value.title === "Edited" && value.track === "ui" && ["left", "right"].includes(value.updatedAt);
          }),
        ),
      );

      const history = await first.command<{ events: ProjectSyncState[]; current: unknown }>(project.id, "sync-history");
      expect(history.current).toMatchObject({ state: "synced", offlineReady: true, pendingItems: 0 });
      expect(history.events).toEqual(expect.arrayContaining(["local", "offline", "synced"]));
      // Reconnecting after the first download catches up; it never reports the first download again.
      const firstSynced = history.events.indexOf("synced");
      const madeLocal = history.events.indexOf("local", firstSynced);
      expect(history.events.slice(firstSynced, madeLocal)).toContain("offline");
      expect(history.events.slice(firstSynced, madeLocal)).not.toContain("first-download-incomplete");
      // Retire the finished source while the other device restarts cold; drain removal before root cleanup.
      firstHomeCleanup = retireDeviceHome(first.host.child, join(root, "first"), failures);
      const stopped = await Promise.allSettled([picker.close(), peer.stop(), stopProcess(second.host.child)]);
      picker = undefined;
      const stoppingFailures = stopped.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
      if (stoppingFailures.length) throw new AggregateError(stoppingFailures, "Could not stop the online devices");
      phase("online browser and second host stopped");
      await reopenPreparedProjectOffline(async () => {
        second = await startDevice(join(root, "second"), env.second);
        started.second = second;
        expect((await second.client.account.projectSyncStatus(project.id)).offlineReady).toBe(false);
        return { baseUrl: second.host.baseUrl, token: second.host.descriptor.token, projectId: project.id };
      });
      expect((await second.client.projects.folder(project.id)).path).toBe(folderAfterSelection.path);
      expect(await second.command<string>(project.id, "read-file", { path: "new-note.md" })).toBe(
        "Written on the new machine",
      );
      phase("prepared project reopened offline after restart");
    } catch (error) {
      failures.push(error);
    } finally {
      const cleanup = await Promise.allSettled([
        devices?.browser.close(),
        firstHomeCleanup ?? (devices ? stopProcess(devices.first.host.child) : undefined),
        devices ? stopProcess(devices.second.host.child) : undefined,
        peer.stop(),
      ]);
      cleanup.push(...(await Promise.allSettled([rm(root, { recursive: true, force: true })])));
      failures.push(...cleanup.flatMap((result) => (result.status === "rejected" ? [result.reason] : [])));
    }
    if (failures.length) throw new AggregateError(failures, "Cloud picker scenario or cleanup failed");
  },
  TWO_DEVICE_TEST_TIMEOUT,
);
