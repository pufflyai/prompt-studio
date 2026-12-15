import { expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { createTestApp } from "../../../test-utils/create-test-app";
import * as defaultInstallQueue from "../../extensions/default-extension-install-queue";
import * as provisioning from "../../workspaces/provision-coordinator";

test("acknowledges a new local project for onboarding while its workspace is still initializing", async () => {
  const folder = await mkdtemp(join(tmpdir(), "early-project-setup-"));
  const handle = await createTestApp();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const runProvisioning = provisioning.runWorkspaceProvisioning;
  const provision = spyOn(provisioning, "runWorkspaceProvisioning").mockImplementation(async (...args) => {
    entered.resolve();
    await release.promise;
    return runProvisioning(...args);
  });
  const request = async () =>
    handle.app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json", prefer: "respond-async" },
      body: JSON.stringify({ initial_workspace: { provider_id: "pstdio.root", params: { path: folder } } }),
    });
  const opening = request();
  let reopening: Promise<Response> | undefined;
  try {
    await entered.promise;
    const receipt = await Promise.race([opening, Bun.sleep(500).then(() => null)]);
    expect(receipt?.status).toBe(201);
    const project = await receipt!.json();
    expect(project).toMatchObject({ created: true, setupPending: true });
    expect(await handle.deps.workspaceService.getDefault(project.id)).toMatchObject({ initializing: true });

    reopening = request();
    release.resolve();
    const reopened = await reopening;
    expect(reopened.status).toBe(200);
    expect(await reopened.json()).toMatchObject({ id: project.id, created: false });
    expect(await handle.deps.workspaceService.getDefault(project.id)).toMatchObject({ initializing: false });
    expect(provision).toHaveBeenCalledTimes(1);
  } finally {
    release.resolve();
    await Promise.allSettled([opening, reopening]);
    provision.mockRestore();
    await handle.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test("concurrent projects open with complete defaults after a held installation", async () => {
  const root = await mkdtemp(join(tmpdir(), "concurrent-project-defaults-"));
  const previous = { home: process.env.PSTDIO_HOME, defaults: process.env.PSTDIO_DEFAULT_EXTENSIONS };
  process.env.PSTDIO_HOME = join(root, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  const handle = await createTestApp();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const gate = Bun.serve({
    port: 0,
    async fetch() {
      entered.resolve();
      await release.promise;
      return new Response("ready");
    },
  });
  const requests: Promise<Response>[] = [];
  const secondPreparation = Promise.withResolvers<void>();
  const enqueue = defaultInstallQueue.enqueueDefaultExtensionInstall;
  let preparations = 0;
  const observePreparation = spyOn(defaultInstallQueue, "enqueueDefaultExtensionInstall").mockImplementation(
    (install, signal) => {
      const pending = enqueue(install, signal);
      if (++preparations === 2) secondPreparation.resolve();
      return pending;
    },
  );
  try {
    const source = join(root, "source");
    await mkdir(source);
    await writeFile(
      join(source, "package.json"),
      JSON.stringify({
        name: "shared-defaults",
        publisher: "example",
        version: "1.0.0",
        main: "./extension.ts",
        engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      }),
    );
    await writeFile(
      join(source, "extension.ts"),
      `await fetch(${JSON.stringify(gate.url.href)}); export default {views:[{
        id:"ready",ref:{kind:"view",id:"ready"},title:"Ready",
        body:{kind:"controls",query:()=>({params:[]})}
      }]};`,
    );
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([
      { source, installName: "shared-defaults", skipInstall: true },
    ]);
    const open = async (name: string) => {
      const path = join(root, name);
      await mkdir(path);
      return handle.app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ initial_workspace: { provider_id: "pstdio.root", params: { path } } }),
      });
    };
    requests.push(open("first"));
    await entered.promise;
    requests.push(open("second"));
    await secondPreparation.promise;
    const listed = await handle.app.request("/v1/projects/query");
    expect((await listed.json()).items).toHaveLength(0);
    release.resolve();

    for (const response of await Promise.all(requests)) {
      expect(response.status).toBe(201);
      const project = await response.json();
      expect(project.extension_warnings ?? []).toEqual([]);
      const metadata = await handle.app.request(`/v1/projects/${project.id}/extensions/ui`);
      expect((await metadata.json()).views).toContainEqual(
        expect.objectContaining({ extensionId: "example.shared-defaults", localId: "ready" }),
      );
    }
  } finally {
    release.resolve();
    await Promise.allSettled(requests);
    observePreparation.mockRestore();
    gate.stop(true);
    await handle.close();
    await rm(root, { recursive: true, force: true });
    if (previous.home === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previous.home;
    if (previous.defaults === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
    else process.env.PSTDIO_DEFAULT_EXTENSIONS = previous.defaults;
  }
});

test("folder setup stays pending until extension activation has settled", async () => {
  const folder = await mkdtemp(join(tmpdir(), "project-activation-pending-"));
  const handle = await createTestApp();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const activate = spyOn(handle.deps.extensionRuntimeCatalog, "activate").mockImplementation(async () => {
    entered.resolve();
    await release.promise;
    throw new Error("Project tools did not activate");
  });
  const opening = handle.app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json", prefer: "respond-async" },
    body: JSON.stringify({ initial_workspace: { provider_id: "pstdio.root", params: { path: folder } } }),
  });
  try {
    const response = await opening;
    expect(response.status).toBe(201);
    const { id } = await response.json();
    await entered.promise;
    const status = async () => (await handle.app.request(`/v1/projects/${id}`)).json();
    // Project hooks use the default workspace after filesystem provisioning releases its lease.
    expect(await handle.deps.workspaceService.getDefault(id)).toMatchObject({ initializing: false });
    expect(await status()).toMatchObject({ setupPending: true });
    const joined = Promise.withResolvers<void>();
    const ongoingSetup = handle.deps.projectService.ongoingSetup;
    const observeOpen = spyOn(handle.deps.projectService, "ongoingSetup").mockImplementation((id) => {
      joined.resolve();
      return ongoingSetup(id);
    });
    const selecting = handle.app.request(`/v1/projects/${id}/open`, { method: "POST" });
    try {
      await joined.promise;
      release.resolve();
      const selected = await selecting;
      expect(selected.ok).toBe(false);
      expect(await selected.json()).toMatchObject({ error: "Project tools did not activate" });
    } finally {
      observeOpen.mockRestore();
    }
    expect(activate).toHaveBeenCalledTimes(1);
    await handle.deps.projectService.drainSetups();
    expect(await status()).not.toHaveProperty("setupPending");
    expect(await handle.deps.workspaceService.getDefault(id)).toMatchObject({
      initializing: false,
      setup_error: "Project tools did not activate",
    });
  } finally {
    release.resolve();
    await handle.deps.projectService.drainSetups();
    activate.mockRestore();
    await handle.close();
    await rm(folder, { recursive: true, force: true });
  }
});
