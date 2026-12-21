import { expect } from "bun:test";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createFilesStorageService } from "pst-storage";
import { EventBus } from "../features/sync/event-bus";
import { expectRejection } from "../test-utils/expect-rejection";
import { uninstallProjectExtension } from "./extension-uninstall";
import { createFileService } from "./file-service";
import { testLocalServices } from "./local-services.test-fixture";

for (const mode of ["storage-failure", "delete-failure", "other-provider"]) {
  const anotherProvider = mode === "other-provider";
  testLocalServices(`owned file cleanup: ${mode}`, async (store, storageRoot) => {
    const root = dirname(storageRoot);
    const project = await store.projects.create({ name: "Owned files" });
    const { sources, instances } = store;
    const sourcePath = join(root, "source");
    await mkdir(sourcePath);
    const source = await sources.register({
      install_name: "files",
      extension_id: "example.files",
      display_name: "Files",
      source_kind: "local_path",
      source_path: sourcePath,
    });
    const instance = await instances.create({
      installed_extension_id: source.id,
      scope_type: "project",
      scope_id: project.id,
    });
    let remainingInstance = instance;
    if (anotherProvider) {
      const other = await sources.register({
        install_name: "alternate-files",
        extension_id: "example.files",
        display_name: "Alternate",
        source_kind: "local_path",
        source_path: join(root, "other"),
      });
      remainingInstance = await instances.create({
        installed_extension_id: other.id,
        scope_type: "project",
        scope_id: project.id,
        enabled: false,
      });
    }
    const eventBus = new EventBus();
    const storage = createFilesStorageService(storageRoot);
    let fail = mode === "storage-failure";
    const fileService = createFileService({
      filesDBService: store.files,
      filesStorageService: {
        ...storage,
        fileRemovals: (authority) => {
          const removals = storage.fileRemovals(authority);
          // SQLite retains the original until commit. PGlite stages it first.
          const checkBytes = (start: typeof removals.stage) => async (file: Parameters<typeof start>[0]) => {
            if (fail) throw new Error("File bytes unavailable");
            return start(file);
          };
          return { ...removals, stage: checkBytes(removals.stage), prepare: checkBytes(removals.prepare) };
        },
      },
      eventBus,
    });
    const binding = store.extensionFiles;
    const file = await fileService.upload(
      { project_id: project.id, file_name: "Saved.md", file_kind: "extension", data: Buffer.from("Keep this file") },
      (created) =>
        binding
          .attach({
            project_id: project.id,
            extension_instance_id: instance.id,
            scope_type: "project",
            scope_id: project.id,
            file_id: created.id,
          })
          .then(() => {}),
    );
    const deps = {
      extensionInstancesService: instances,
      installedExtensionSourcesService: sources,
      extensionUserDataService: store.extensionUserDataService,
      fileService,
      eventBus,
      recovery: store.recovery,
      notifyInstalledSourcesChanged: async () => {},
    };
    const input = { projectId: project.id, instanceId: instance.id, deleteUserData: true };
    if (mode === "delete-failure") {
      if ("sqlite" in store)
        store.sqlite.exec(
          "CREATE TRIGGER reject_file_delete BEFORE DELETE ON files BEGIN SELECT RAISE(ABORT, 'Rejected file deletion'); END",
        );
      else
        await store.pglite.exec(`
          CREATE FUNCTION reject_file_delete() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN RAISE EXCEPTION 'Rejected file deletion'; END $$;
          CREATE TRIGGER reject_file_delete BEFORE DELETE ON files
          FOR EACH ROW EXECUTE FUNCTION reject_file_delete();
        `);
    }
    const before = eventBus.seq;
    if (!anotherProvider) {
      await expectRejection(uninstallProjectExtension(deps, input)).toThrow(
        mode === "delete-failure" ? /Failed query|Rejected file deletion/ : "File bytes unavailable",
      );
      expect(await instances.get(instance.id)).not.toBeNull();
      expect(
        await binding.getOwnedFile({ project_id: project.id, extension_instance_id: instance.id, file_id: file.id }),
      ).not.toBeNull();
      expect(await readFile(file.storage_path, "utf8")).toBe("Keep this file");
      expect(eventBus.getSince(before).filter((event) => event.table === "files" && event.op === "delete")).toEqual([]);
      fail = false;
      if (mode === "delete-failure") {
        if ("sqlite" in store) store.sqlite.exec("DROP TRIGGER reject_file_delete");
        else await store.pglite.exec("DROP TRIGGER reject_file_delete ON files");
      }
    }
    await uninstallProjectExtension(deps, input);
    if (anotherProvider) {
      expect(
        await binding.getOwnedFile({
          project_id: project.id,
          extension_instance_id: remainingInstance.id,
          file_id: file.id,
        }),
      ).not.toBeNull();
      expect(await readFile(file.storage_path, "utf8")).toBe("Keep this file");
      expect(eventBus.getSince(before).filter((event) => event.table === "files" && event.op === "delete")).toEqual([]);
    } else {
      expect(await fileService.get(file.id)).toBeNull();
      expect(await Bun.file(file.storage_path).exists()).toBe(false);
      expect(
        eventBus
          .getSince(before)
          .filter((event) => event.table === "files" && event.op === "delete")
          .map((event) => event.data),
      ).toEqual([{ id: file.id }]);
    }
  });
}
