import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { productionAppDependencies, wireAppExtensionServices } from "./app-extension-services";
import { createAppLocalDomainServices } from "./app-local-domain-services";
import { createExtensionBlobsApi } from "./features/extensions/command-environment/blobs";
import { createMemoryConnectionSecretStore } from "./features/extensions/connection-secret-store";
import { EventBus } from "./features/sync/event-bus";
import { createRecordsBoardSync } from "./features/views/records-board-sync";
import { createProjectWork } from "./services/project-work";
import { createSqliteSyncService } from "./services/sqlite-sync-service";
import { createSqliteAppRecordsState } from "./sqlite-app-records-state";

test("extension startup publishes a Records catalog from the SQLite registry without a legacy database", async () => {
  const home = mkdtempSync(join(tmpdir(), "local-domain-services-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const eventBus = new EventBus();
  const storageRoot = join(home, "storage");
  const state = createSqliteAppRecordsState({
    db: connection.db,
    home,
    storageRoot,
    deviceId: "device",
    eventBus,
    identity: () => undefined,
    cleanup: {
      onCleanupError: (error) => {
        throw error;
      },
      onRepaired: () => {},
    },
  });
  state.local.projects.create({ id: "p", name: "Project" });
  const boards = createRecordsBoardSync({
    records: state.manager.records,
    eventBus,
    projectIds: state.app.syncState.projectIds,
  });

  const work = createProjectWork();
  const previous = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = home;
  try {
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
    const domain = createAppLocalDomainServices({
      dbs: state.app,
      syncService: createSqliteSyncService({ local: state.app.syncState, boards }),
      eventBus,
      storageRoot,
      projectWork: work,
      workspaceHooks: {},
    });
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
      extensionUserDataService: { hasUserData: unavailable, deleteForInstance: unavailable },
      recovery: { exclusive: unavailable },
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
      let allowed = true;
      const files = state.extensionFiles(domain.fileService, async () => {
        if (!allowed) throw new Error("Write refused");
      });
      const api = createExtensionBlobsApi(
        { extensionFileService: files },
        {
          projectId: "p",
          extensionInstanceId: active.extensionInstanceId,
          extensionId: active.extensionId,
          scopeType: "project",
          scopeId: "p",
        },
      );
      const payload = Buffer.alloc(1_500_001, 45);
      const put = await api.put({ name: "notes.bin", data: payload, mimeType: "application/octet-stream" });
      expect(await api.getBytes(put.id)).toEqual(new Uint8Array(payload));
      expect((await api.list()).map((file) => file.id)).toEqual([put.id]);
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
    } finally {
      services.unsubscribeExtensionEvents();
      await services.extensionRuntime.dispose();
    }
  } finally {
    if (previous === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previous;
    await boards.close();
    await state.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
