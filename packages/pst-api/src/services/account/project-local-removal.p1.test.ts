import { expect } from "bun:test";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createMemoryConnectionSecretStore } from "../../features/extensions/connection-secret-store";
import { openTestApp } from "../../test-utils/create-test-app";
import { expectRejection } from "../../test-utils/expect-rejection";
import { testProjectHome, testSqliteProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { historyNamespace } from "../personal-history/log-files";
import { nativeAccountFile } from "./native-account";
import { createNativeStore } from "./native-store";
import { saveOfflineNote } from "./offline-note.fixture";
import { createProjectCopyStore } from "./project-copy-store";

const openPeer = async (root: string, home: string, storage: "records" | "legacy") => {
  await mkdir(root);
  process.env.PSTDIO_HOME = root;
  try {
    const peer = await openTestApp({
      databasePath: join(root, "pstdio.db"),
      storageRoot: join(root, "storage"),
      connectionSecretStore: createMemoryConnectionSecretStore(),
    });
    try {
      await peer.startupSettled;
      expect(peer.deps.extensionApiMode.storage).toBe(storage);
      return peer;
    } catch (error) {
      await peer.close();
      throw error;
    }
  } finally {
    process.env.PSTDIO_HOME = home;
  }
};

const request = (host: EndpointApp, path: string, body?: object) =>
  host.app.request(
    `/v1${path}`,
    body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : undefined,
  );

const settleCleanup = async (actions: unknown[]) => {
  const results = await Promise.allSettled(actions);
  const failure = results.find((result) => result.status === "rejected");
  if (failure?.status === "rejected") throw failure.reason;
};

testProjectHome(
  "independently created projects can be deleted offline or when Cloud sign-in is required",
  async ({ root, databasePath, storageRoot, open }) => {
    let stall = false;
    const waiting = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const manager = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch() {
        if (stall) {
          waiting.resolve();
          await release.promise;
        }
        return Response.json({ error: "Offline" }, { status: 503 });
      },
    });
    let host: EndpointApp | undefined;
    try {
      host = await open();
      const { environmentId } = await host.deps.environmentService.get();
      const store = createNativeStore(nativeAccountFile(databasePath, storageRoot));
      const login = {
        managerOrigin: manager.url.origin,
        relayOrigin: manager.url.origin,
        accountId: "account",
        deviceId: environmentId,
        token: "test-credential",
      };
      await store.save(login);
      await host.deps.accountService.refresh();
      const create = async (name: string) => {
        const folder = join(root, name);
        await mkdir(folder);
        await writeFile(join(folder, "notes.txt"), "Keep the source.");
        const response = await request(host!, "/projects", {
          name,
          initial_workspace: { provider_id: "pstdio.root", params: { path: folder } },
        });
        expect(response.status).toBe(201);
        const { id } = (await response.json()) as { id: string };
        return { id, folder };
      };
      const offline = await create("offline");
      const signedOut = await create("signed-out");
      const attemptedEnrollment = await create("attempted-enrollment");
      const unknown = await host.deps.projectService.create({ id: crypto.randomUUID(), name: "Unverified identity" });
      const remove = (id: string) => host!.app.request(`/v1/projects/${id}`, { method: "DELETE" });

      stall = true;
      const deletion = Promise.resolve(remove(offline.id));
      await waiting.promise;
      try {
        expect(
          await Promise.race([deletion.then(({ status }) => status), Bun.sleep(5_000).then(() => "waiting")]),
        ).toBe(204);
      } finally {
        stall = false;
        release.resolve();
        await deletion;
      }
      expect(await readFile(join(offline.folder, "notes.txt"), "utf8")).toBe("Keep the source.");

      const enrollment = await host.app.request(`/v1/account/projects/${attemptedEnrollment.id}`, { method: "PUT" });
      expect(enrollment.ok).toBe(false);
      expect((await remove(attemptedEnrollment.id)).status).toBe(409);
      await store.reject(login.token, login);
      await host.close();
      host = await open();
      expect(await host.deps.accountService.status()).toMatchObject({ login: null, signInRequired: true });
      expect(await (await request(host, "/account/projects")).json()).toMatchObject({
        membershipKnown: false,
        localProjectIds: [signedOut.id],
      });
      expect((await remove(signedOut.id)).status).toBe(204);
      expect(await readFile(join(signedOut.folder, "notes.txt"), "utf8")).toBe("Keep the source.");
      expect((await remove(unknown.id)).status).toBe(409);
    } finally {
      await settleCleanup([host?.close(), manager.stop(true)]);
    }
  },
);

testProjectHome(
  "a fresh local project that another device enables requires Make local before deletion",
  async ({ root, home, databasePath, storageRoot, mode, open }) => {
    let id = "";
    let enabled = false;
    let offline = false;
    let revoked = false;
    const manager = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(input) {
        const path = new URL(input.url).pathname;
        if (revoked) return Response.json({ error: "Device removed" }, { status: 401 });
        if (offline) return Response.json({ error: "offline" }, { status: 503 });
        if (path === "/v1/account") return Response.json({ features: { relay: true } });
        if (path === "/v1/workbenches") return Response.json(enabled ? [{ workbenchId: id }] : []);
        if (path === `/v1/workbenches/${id}` && input.method === "POST") enabled = true;
        if (path === `/v1/workbenches/${id}/remove`) enabled = false;
        return Response.json({ ok: true });
      },
    });
    let host: EndpointApp | undefined;
    let second: EndpointApp | undefined;
    try {
      host = await open();
      const firstFolder = join(root, "first-project");
      await mkdir(firstFolder);
      const project = await request(host, "/projects", {
        name: "New Cloud project",
        initial_workspace: { provider_id: "pstdio.root", params: { path: firstFolder } },
      });
      expect(project.status).toBe(201);
      ({ id } = (await project.json()) as { id: string });
      const file = await host.deps.fileService.upload({
        project_id: id,
        file_name: "local-only.txt",
        file_kind: "attachment",
        data: Buffer.from("Unpublished work"),
      });
      const { environmentId } = await host.deps.environmentService.get();
      const store = createNativeStore(nativeAccountFile(databasePath, storageRoot));
      await store.save({
        managerOrigin: manager.url.origin,
        relayOrigin: manager.url.origin,
        accountId: "account",
        deviceId: environmentId,
        token: "device-credential",
      });
      await host.deps.accountService.refresh();
      expect((await host.deps.accountService.status()).cloudProjectsLoaded).toBe(true);
      const secondRoot = join(root, "second");
      const secondFolder = join(root, "second-project");
      await mkdir(secondFolder);
      second = await openPeer(secondRoot, home, mode.storage);
      const secondEnvironment = await second.deps.environmentService.get();
      const bound = await second.app.request(`/v1/projects/${id}/environment-binding`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          environmentId: secondEnvironment.environmentId,
          name: "New Cloud project",
          initial_workspace: { provider_id: "pstdio.root", params: { path: secondFolder } },
        }),
      });
      expect(bound.status).toBe(201);
      const secondStore = createNativeStore(
        nativeAccountFile(join(secondRoot, "pstdio.db"), join(secondRoot, "storage")),
      );
      await secondStore.save({
        managerOrigin: manager.url.origin,
        relayOrigin: manager.url.origin,
        accountId: "account",
        deviceId: secondEnvironment.environmentId,
        token: "second-test-credential",
      });
      expect((await second.app.request(`/v1/account/projects/${id}`, { method: "PUT" })).status).toBe(200);
      expect((await host.deps.accountService.status()).cloudProjects).toEqual([]);
      // Another device changed membership; no background refresh has run on this device yet.
      expect((await host.app.request(`/v1/projects/${id}`, { method: "DELETE" })).status).toBe(409);
      expect(await host.deps.projectService.get(id)).not.toBeNull();
      expect(await readFile(file.storage_path, "utf8")).toBe("Unpublished work");
      offline = true;
      await host.deps.accountService.refresh();
      expect((await host.app.request(`/v1/projects/${id}`, { method: "DELETE" })).status).toBe(409);
      expect(await host.deps.projectService.get(id)).not.toBeNull();
      expect(await readFile(file.storage_path, "utf8")).toBe("Unpublished work");
      expect((await host.deps.accountService.status()).cloudProjectsLoaded).toBe(false);
      offline = false;
      revoked = true;
      expect((await host.app.request(`/v1/projects/${id}`, { method: "DELETE" })).status).toBe(409);
      expect(await host.deps.accountService.status()).toMatchObject({ login: null, signInRequired: true });
      expect(await host.deps.projectService.get(id)).not.toBeNull();
      expect(await readFile(file.storage_path, "utf8")).toBe("Unpublished work");

      revoked = false;
      await store.save({
        managerOrigin: manager.url.origin,
        relayOrigin: manager.url.origin,
        accountId: "account",
        deviceId: environmentId,
        token: "replacement-credential",
      });
      expect((await host.app.request(`/v1/account/projects/${id}`, { method: "DELETE" })).status).toBe(200);
      expect((await host.app.request(`/v1/projects/${id}`, { method: "DELETE" })).status).toBe(204);
      expect(await host.deps.projectService.get(id)).toBeNull();
    } finally {
      await settleCleanup([host?.close(), second?.close(), manager.stop(true)]);
    }
  },
);

testProjectHome(
  "removing a local copy preserves its source folder and stays removed after a same-account login",
  async ({ root, home, databasePath, storageRoot, mode, open }) => {
    const id = crypto.randomUUID();
    const name = "Project with a source folder";
    let cloudAvailable = true;
    const manager = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(input) {
        if (!cloudAvailable) return Response.json({ error: "offline" }, { status: 503 });
        const { pathname } = new URL(input.url);
        if (pathname === "/v1/account") return Response.json({ features: { relay: true } });
        if (pathname === "/v1/workbenches") return Response.json([{ workbenchId: id }]);
        if (pathname === "/v1/project-deletions") return Response.json([]);
        if (pathname === "/v1/devices/presence") return Response.json({ ok: true });
        return Response.json({ error: "unavailable" }, { status: 503 });
      },
    });
    let host: EndpointApp | undefined;
    let secondDevice: EndpointApp | undefined;
    const store = createNativeStore(nativeAccountFile(databasePath, storageRoot));
    try {
      const folder = join(root, "source");
      await mkdir(folder);
      const sourceFile = join(folder, "hello.txt");
      await writeFile(sourceFile, "Keep the original source.");
      host = await open();
      const { environmentId } = await host.deps.environmentService.get();
      const login = {
        accountId: "account",
        deviceId: environmentId,
        managerOrigin: manager.url.origin,
        relayOrigin: manager.url.origin,
        token: "first-test-credential",
      };
      await host.deps.projectService.create({ id, name });
      await host.deps.workspaceService.ensureDefault({ project_id: id, name: "Project folder", root_path: folder });
      const note = await saveOfflineNote(host, id, "example.offline-notes", "local edit");
      const attachment = await host.deps.fileService.upload({
        project_id: id,
        file_name: "note.txt",
        file_kind: "attachment",
        data: Buffer.from("Only on this device"),
      });
      const historyPath = join(storageRoot, "personal-history", historyNamespace({ ...login, projectId: id }));
      await host.deps.personalHistoryService.logs.append(historyNamespace({ ...login, projectId: id }), "session", [
        "log",
      ]);
      const secondRoot = join(root, "second");
      secondDevice = await openPeer(secondRoot, home, mode.storage);
      const secondId = (await secondDevice.deps.environmentService.get()).environmentId;
      const secondStore = createNativeStore(
        nativeAccountFile(join(secondRoot, "pstdio.db"), join(secondRoot, "storage")),
      );
      await secondDevice.deps.projectService.create({ id, name });
      await secondStore.save({ ...login, deviceId: secondId, token: "second-device" });
      await secondDevice.deps.accountService.refresh();

      await store.save(login);
      cloudAvailable = false;
      await host.deps.accountService.refresh();
      expect((await host.deps.accountService.status()).cloudProjectsLoaded).toBe(false);
      expect((await host.app.request(`/v1/projects/${id}`, { method: "DELETE" })).status).toBe(409);

      cloudAvailable = true;
      await host.deps.accountService.refresh();
      expect((await host.app.request(`/v1/projects/${id}`, { method: "DELETE" })).status).toBe(409);

      const projectPath = `/account/projects/${id}`;
      const before = await request(host, `${projectPath}/local-removal`);
      expect(before.status).toBe(200);
      expect(await before.json()).toMatchObject({ uploadState: "unknown" });
      const denied = await request(host, `${projectPath}/remove-local`, {});
      expect(denied.status).toBe(409);
      expect(await host.deps.projectService.get(id)).not.toBeNull();
      await note.check();

      const stopped = Promise.withResolvers<void>();
      let signal: AbortSignal | undefined;
      const writer = host.deps.projectService.work.run(id, async (admitted) => {
        signal = admitted;
        await stopped.promise;
      });
      const removing = request(host, `${projectPath}/remove-local`, { discardUnsynced: true });
      try {
        for (let attempt = 0; !host.deps.projectService.work.blocked(id); attempt++) {
          if (attempt === 50) throw new Error("Local removal did not close write admission");
          await Bun.sleep(10);
        }
        expect(signal?.aborted).toBe(false);
        await note.checkFrozen();
        expect(await lstat(attachment.storage_path)).toBeDefined();
      } finally {
        stopped.resolve();
      }
      await writer;
      expect((await removing).status).toBe(200);
      expect(await host.deps.projectService.get(id)).toBeNull();
      for (const path of [attachment.storage_path, historyPath])
        await expectRejection(lstat(path)).toMatchObject({ code: "ENOENT" });
      expect(await readFile(sourceFile, "utf8")).toBe("Keep the original source.");
      await secondDevice.deps.accountService.refresh();
      expect(await secondDevice.deps.projectService.get(id)).toMatchObject({ id, name });
      const catalog = async () => (await request(host!, "/account/projects")).json();
      const removed = { id, name, presence: "cloud-only" };
      expect(await catalog()).toMatchObject({ projects: [removed] });

      await host.close();
      host = undefined;
      cloudAvailable = false;
      host = await open();
      expect(await catalog()).toMatchObject({ projects: [removed] });
      expect(await host.deps.projectService.get(id)).toBeNull();

      cloudAvailable = true;
      await store.forget(login.token);
      await host.deps.accountService.refresh();
      await store.save({ ...login, token: "replacement-test-credential" });
      await host.deps.accountService.refresh();
      expect(await catalog()).toMatchObject({ projects: [removed] });
      expect(await host.deps.projectService.get(id)).toBeNull();
    } finally {
      await secondDevice?.close();
      await host?.close();
      await manager.stop(true);
    }
  },
);

testProjectHome(
  "restart resumes a device removal whose consent was saved before cleanup began",
  async ({ databasePath, storageRoot, open }) => {
    const id = crypto.randomUUID();
    const name = "Accepted removal";
    const path = nativeAccountFile(databasePath, storageRoot);
    const copies = createProjectCopyStore(path);
    let host: EndpointApp | undefined;
    try {
      host = await open();
      const { environmentId: deviceId } = await host.deps.environmentService.get();
      const account = { managerOrigin: "http://127.0.0.1:1", accountId: "account", deviceId };
      await host.deps.projectService.create({ id, name });
      const file = await host.deps.fileService.upload({
        project_id: id,
        file_name: "retained-before-restart",
        file_kind: "attachment",
        data: Buffer.from("previous local bytes"),
      });
      await copies.write({ ...account, projectId: id, name, phase: "removing" });
      await host.close();
      host = await open();

      expect(await host.deps.projectService.get(id)).toBeNull();
      for (let attempt = 0; (await copies.forAccount(account))[0]?.phase !== "cloud-only"; attempt++) {
        if (attempt === 50) throw new Error("Startup did not finish the persisted project removal");
        await Bun.sleep(10);
      }
      await expectRejection(lstat(file.storage_path)).toMatchObject({ code: "ENOENT" });
    } finally {
      await host?.close();
    }
  },
);

testSqliteProjectHome(
  "local removal drains admitted record migrations and rejects late work until release",
  async ({ open }) => {
    const host = await open();
    const entered = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    try {
      await host.startupSettled;
      const { id } = await host.deps.projectService.create({ name: "Removing" });
      const service = host.deps.recordsService!;
      const owner = { projectId: id, ownerId: "example.notes" };
      await service.registerKinds({ ...owner, kinds: { note: { refs: "links" } } });
      const records = service.forOwner(owner);
      const work = host.deps.projectService.work;
      const migration = records.migrate(1, async () => {
        entered.resolve();
        await finish.promise;
        await records.commit({
          operationId: "admitted",
          edits: [{ id: "saved", kind: "note", replace: { title: "kept" } }],
        });
      });
      await entered.promise;
      work.freeze(id);
      let drained = false;
      const draining = work.drain(id).then(() => {
        drained = true;
      });
      try {
        await Bun.sleep(0);
        expect(drained).toBe(false);
        await expectRejection(records.get("saved")).toThrow("This device is removing");
      } finally {
        finish.resolve();
        await Promise.all([migration, draining]);
        work.release(id);
      }
      expect((await records.get("saved"))?.value).toEqual({ title: "kept" });
    } finally {
      finish.resolve();
      await host.close();
    }
  },
);
