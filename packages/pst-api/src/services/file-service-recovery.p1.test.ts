import { expect } from "bun:test";
import { readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { stopUnownedExtensionPreparation } from "pst-extensions";
import { createFilesStorageService } from "pst-storage";
import { EventBus } from "../features/sync/event-bus";
import { uninstallProjectExtension } from "./extension-uninstall";
import { createFileService } from "./file-service";
import { testLocalServices } from "./local-services.test-fixture";
import { createSessionService } from "./session-service";

for (const mode of ["direct", "session", "uninstall"] as const) {
  testLocalServices(`reports committed ${mode} deletion before deferred cleanup`, async (store, root) => {
    try {
      const project = await store.projects.create({ name: "Deferred cleanup" });
      const db = store.files;
      const storage = createFilesStorageService(root);
      const removals = storage.fileRemovals(db.authority);
      const eventBus = new EventBus();
      let stagedPath: string | undefined;
      let failingFileId: string;
      // SQLite keeps the source linked until its metadata transaction commits.
      // Both paths retain the staged inode and must reject a replacement file.
      const failCleanup = (prepare: typeof removals.stage) => async (file: Parameters<typeof prepare>[0]) => {
        const prepared = await prepare(file);
        if (file.id !== failingFileId) return prepared;
        return {
          rollback: prepared.rollback,
          async commit() {
            const directory = dirname(file.storage_path);
            const entry = (await readdir(directory)).find((name) => name.includes(".pstdio-remove-"));
            expect(entry).toBeDefined();
            stagedPath = join(directory, entry!);
            await rename(stagedPath, `${stagedPath}.original`);
            await writeFile(stagedPath, "conflicting staging path");
            await prepared.commit();
          },
        };
      };
      const service = createFileService({
        filesDBService: db,
        eventBus,
        filesStorageService: {
          ...storage,
          fileRemovals: () => ({
            ...removals,
            stage: failCleanup(removals.stage),
            prepare: failCleanup(removals.prepare),
          }),
        },
      });
      const file = await service.upload({
        project_id: project.id,
        file_name: "saved.txt",
        file_kind: mode === "session" ? "session_messages" : "attachment",
        data: Buffer.from("original bytes"),
      });
      failingFileId = file.id;
      const remove = async () => {
        if (mode === "session") {
          const raw = store.sessions;
          const session = await raw.create({
            project_id: project.id,
            title: "Recovery",
            agent: "test",
            status: "completed",
          });
          await raw.update(session.id, { session_file_id: file.id });
          const result = await createSessionService({ sessionsDb: raw, eventBus }).remove(session.id, service);
          return result.status === "removed" && (await raw.get(session.id)) === null;
        }
        if (mode === "uninstall") {
          const sources = store.sources;
          const instances = store.instances;
          const source = await sources.register({
            install_name: "cleanup",
            extension_id: "example.cleanup",
            display_name: "Cleanup fixture",
            source_kind: "local_path",
            source_path: join(root, "extension"),
          });
          const instance = await instances.create({
            installed_extension_id: source.id,
            scope_type: "project",
            scope_id: project.id,
          });
          const extra = await service.upload({
            project_id: project.id,
            file_name: "extra.txt",
            file_kind: "attachment",
            data: Buffer.from("also removed"),
          });
          await store.setOwner(source.extension_id, [file.id, extra.id]);
          const result = await uninstallProjectExtension(
            {
              extensionInstancesService: instances,
              installedExtensionSourcesService: sources,
              extensionUserDataService: store.extensionUserDataService,
              recovery: store.recovery,
              eventBus,
              fileService: service,
              notifyInstalledSourcesChanged: async () => {},
            },
            { instanceId: instance.id, projectId: project.id, deleteUserData: true },
          );
          return Boolean(result) && (await instances.get(instance.id)) === null && (await db.get(extra.id)) === null;
        }
        return service.remove(file.id);
      };
      const outcome = await remove().catch(String);
      const removalEvents = () =>
        eventBus
          .getSince(0)
          .filter((e) => e.table === "files" && e.op === "delete" && (e.data as { id: string }).id === file.id);
      expect(await db.get(file.id)).toBeNull();
      expect(removalEvents()).toHaveLength(1);
      expect(await readFile(stagedPath!, "utf8")).toBe("conflicting staging path");
      expect(outcome).toBe(true);

      await rm(stagedPath!);
      await rename(`${stagedPath}.original`, stagedPath!);
      await service.recoverRemovals({ fileId: file.id });
      expect(await Bun.file(stagedPath!).exists()).toBe(false);
      expect(await Bun.file(file.storage_path).exists()).toBe(false);
      expect(removalEvents()).toHaveLength(1);
    } finally {
      if (mode === "uninstall") await stopUnownedExtensionPreparation();
    }
  });
}
testLocalServices("an edit settles interrupted byte rollback before updating the file", async (store, root) => {
  const project = await store.projects.create({ name: "Recovery" });
  const db = store.files;
  const storage = createFilesStorageService(root);
  const service = createFileService({ filesDBService: db, filesStorageService: storage, eventBus: new EventBus() });
  const file = await service.upload({
    project_id: project.id,
    file_name: "Saved.md",
    file_kind: "attachment",
    data: Buffer.from("before deletion"),
  });
  const staged = await storage.fileRemovals(db.authority).stage({ ...file, owner: "pstdio" });
  // A transient path conflict prevents rollback after the metadata survives.
  await writeFile(file.storage_path, "conflicting bytes");
  await expect(staged.rollback()).rejects.toThrow("conflicting bytes");
  await rm(file.storage_path);

  await service.update(file.id, { data: Buffer.from("edited after recovery") });
  expect(await readFile(file.storage_path, "utf8")).toBe("edited after recovery");
  expect(await service.remove(file.id)).toBe(true);
  expect(await service.get(file.id)).toBeNull();
  expect(await Bun.file(file.storage_path).exists()).toBe(false);
});
