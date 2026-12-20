import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { productionAppDependencies, wireAppExtensionServices } from "./app-extension-services";
import { createRecordFilesApi } from "./features/extensions/command-environment/blobs";
import { createMemoryConnectionSecretStore } from "./features/extensions/connection-secret-store";
import { EventBus } from "./features/sync/event-bus";
import { openSqliteAppDomain } from "./open-sqlite-app-domain";

test("extension startup publishes a Records catalog from the SQLite registry without a legacy database", async () => {
  const home = mkdtempSync(join(tmpdir(), "local-domain-services-"));
  const eventBus = new EventBus();
  const storageRoot = join(home, "storage");
  let allowed = true;
  const { state, domain, close } = await openSqliteAppDomain({
    experimental: true,
    workspaceHooks: {},
    beforeFileWrite: async () => {
      if (!allowed) throw new Error("Write refused");
    },
    home,
    storageRoot,
    eventBus,
    identity: () => undefined,
    cleanup: {
      onCleanupError: (error) => {
        throw error;
      },
      onRepaired: () => {},
    },
  });
  const previous = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = home;
  try {
    await domain.projectService.create({ id: "p", name: "Project" });
    const folder = join(home, "fixture");
    mkdirSync(folder);
    writeFileSync(
      join(folder, "package.json"),
      JSON.stringify({
        name: "notes",
        publisher: "example",
        displayName: "Notes",
        version: "1.0.0",
        main: "./extension.ts",
        type: "module",
        engines: { pstdio: "^0.7.0" },
      }),
    );
    writeFileSync(join(folder, "extension.ts"), 'export default {storage:{kinds:{note:{text:["/body"]}}}};');
    const installed = state.local.extensions.register({
      install_name: "notes",
      extension_id: "example.notes",
      display_name: "Notes",
      source_kind: "local_path",
      source_path: folder,
    });
    state.local.extensions.enable("p", installed.id);
    const unavailable = (): never => {
      throw new Error("Unexpected request outside extension startup");
    };
    const services = await wireAppExtensionServices({
      ...state.extensionBindings,
      eventBus,
      storageRoot,
      projectService: domain.projectService,
      workspaceService: domain.workspaceService,
      fileService: domain.fileService,
      config: { buildWebviews: false, release: null },
      accountService: {
        isExtensionManaged: async () => false,
        status: async () => ({ login: null, cloudProjects: [], cloudProjectsLoaded: true, features: null }),
      },
      dependencies: { ...productionAppDependencies, connectionSecretStore: createMemoryConnectionSecretStore() },
      provisionWorkspacesUsingSource: async () => {},
      getProjectExtensionDeps: unavailable,
      getTargetDeps: unavailable,
    });
    try {
      await services.extensionStartup;
      await services.extensionRuntime.ready;
      const snapshot = await services.extensionRuntimeCatalog.get("p");
      expect(snapshot.project.id).toBe("p");
      expect(snapshot.recordStorage).toMatchObject([
        { extensionId: "example.notes", kinds: { note: { text: ["/body"] } } },
      ]);
      const owner = { projectId: "p", ownerId: "example.notes" };
      expect(state.manager.records.kindSignature(owner, { note: { text: ["/body"] } })).toBeDefined();
      const notes = state.manager.records.forOwner(owner);
      await notes.commit({ operationId: "create", edits: [{ id: "one", kind: "note", replace: { body: "ready" } }] });
      expect((await notes.get("one"))?.value.body).toBe("ready");
      const active = state.app.extensionOwners.resolveActive("p", "example.notes")!;
      expect(await state.extensionBindings.extensionUserDataService.hasUserData(active.extensionInstanceId)).toBe(true);
      const files = domain.extensionFileService;
      const api = createRecordFilesApi(
        { extensionFileService: files },
        {
          projectId: "p",
          extensionInstanceId: active.extensionInstanceId,
          extensionId: active.extensionId,
        },
      );
      const payload = Buffer.alloc(1_500_001, 45);
      const put = await api.put({ name: "notes.bin", data: payload, mimeType: "application/octet-stream" });
      expect(await api.getBytes(put.id)).toEqual(new Uint8Array(payload));
      expect((await api.list()).map((file) => file.id)).toEqual([put.id]);

      const ticket = { type: "resource", id: "t1" };
      const attachment = await api.put({ name: "same-name.md", data: new Uint8Array([1, 2]) }, ticket);
      expect(await api.list(ticket)).toEqual([attachment]);
      expect(await api.list({ type: "resource", id: "t2" })).toEqual([]);
      expect(await api.list({ type: "import", id: "t1" })).toEqual([]);
      expect(await api.list()).toEqual([put]);
      await api.update(attachment.id, { name: "next.md", data: new Uint8Array([3]) });
      expect((await api.list(ticket)).map((file) => file.id)).toEqual([attachment.id]);
      expect(await api.getBytes(attachment.id)).toEqual(new Uint8Array([3]));
      await expect(api.list({ type: "resource", id: "" })).rejects.toThrow("scope");
      await api.delete(attachment.id);
      expect(await api.list(ticket)).toEqual([]);
      const byName = { project_id: "p", extension_instance_id: "example.notes", file_id: put.id };
      const current = await files.getOwnedFile(byName);
      expect(current?.size_bytes).toBe(payload.length);
      expect(await files.getOwnedFile({ ...byName, project_id: "other" })).toBeNull();
      expect(await files.getOwnedFile({ ...byName, extension_instance_id: "example.other" })).toBeNull();
      expect(await state.app.filesDBService.get(put.id)).toMatchObject({ hash: put.hash, file_name: "notes.bin" });
      allowed = false;
      await expect(api.delete(put.id)).rejects.toThrow("Write refused");
      allowed = true;
      const previousVersion = await files.read(current!);
      const update = await api.update(put.id, { name: "next.txt", data: Buffer.from("next"), mimeType: "text/plain" });
      expect(await new Response(previousVersion).bytes()).toEqual(new Uint8Array(payload));
      expect(update).toMatchObject({ name: "next.txt", mimeType: "text/plain", size: 4 });
      expect(await api.getBytes(put.id)).toEqual(new Uint8Array(Buffer.from("next")));
      await expect(files.read(current!)).rejects.toThrow("File changed");
      await api.delete(put.id);
      expect(await api.get(put.id)).toBeUndefined();
      expect(await state.app.filesDBService.get(put.id)).toBeNull();
      const last = await api.put({ name: "kept.bin", data: Buffer.from("keep"), mimeType: "application/octet-stream" });
      const assets = state.manager.records.forAssets(owner);
      const asset = await assets.stage({
        operationId: "original-asset",
        source: new Blob(["contents"], { type: "text/plain" }),
      });
      await notes.commit({
        operationId: "asset",
        edits: [{ id: "attachment", kind: "note", replace: { file: { $asset: asset }, body: "file" } }],
      });
      const removal = { instanceId: active.extensionInstanceId, projectId: "p" };
      expect(await services.extensionService.uninstallProjectExtension(removal)).toMatchObject({ retainedData: true });
      expect((await state.app.extensionInstancesDBService.get(removal.instanceId))?.enabled).toBe(false);
      expect((await notes.get("one"))?.value.body).toBe("ready");
      expect(await state.app.filesDBService.get(last.id)).not.toBeNull();
      expect(
        await services.extensionService.uninstallProjectExtension({ ...removal, deleteUserData: true }),
      ).toMatchObject({ retainedData: false });
      expect(await state.app.extensionInstancesDBService.get(removal.instanceId)).toBeNull();
      expect(await state.app.filesDBService.get(last.id)).toBeNull();
      expect(await notes.get("one")).toBeUndefined();
      expect(await assets.getTransfer("original-asset")).toBeUndefined();
      await expect(assets.read(asset)).rejects.toThrow();
      const replacement = await services.extensionService.enableInstalledSourceForProject({
        displayName: "Notes",
        extensionId: "example.notes",
        installName: "notes",
        manifest: {},
        name: "notes",
        projectId: "p",
        sourcePath: folder,
      });
      expect(replacement).toBeTruthy();
      await notes.commit({
        operationId: "create",
        edits: [{ id: "one", kind: "note", replace: { body: "reinstalled" } }],
      });
      expect((await notes.get("one"))?.value.body).toBe("reinstalled");
    } finally {
      services.unsubscribeExtensionEvents();
      await services.extensionRuntime.dispose();
    }
  } finally {
    if (previous === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previous;
    await close();
    rmSync(home, { recursive: true, force: true });
  }
});
