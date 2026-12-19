import { expect, test } from "bun:test";
import { createSqliteExtensionFilesAppService } from "./extension-files";
import { createExtensionInstancesDBService } from "./extension-instances";
import { createSqliteFilesAppService } from "./files";
import { createInstalledExtensionSourcesDBService } from "./installed-sources";
import { createSqliteProjectsAppService } from "./projects";
import { createDb } from "./sqlite-app.fixture";

test("extension files remain accessible through another provider for the same stable owner", async () => {
  const store = await createDb({ path: ":memory:" });
  try {
    const project = await createSqliteProjectsAppService(store.db).create({ name: "Files" });
    const instances = [];
    for (const suffix of ["a", "b"]) {
      const source = await createInstalledExtensionSourcesDBService(store.db).register({
        install_name: `files-${suffix}`,
        extension_id: "example.files",
        display_name: "Files",
        source_kind: "local_path",
        source_path: `/files-${suffix}`,
      });
      instances.push(
        await createExtensionInstancesDBService(store.db).create({
          installed_extension_id: source.id,
          scope_type: "project",
          scope_id: project.id,
        }),
      );
    }
    const stamp = "2026-11-20T12:00:00.000Z";
    const file = {
      id: crypto.randomUUID(),
      project_id: project.id,
      file_name: "Saved.md",
      file_kind: "extension",
      storage_path: "/saved.md",
      mime_type: "text/markdown",
      size_bytes: 10,
      hash: "hash",
      created_at: stamp,
      updated_at: stamp,
    };
    await createSqliteFilesAppService(store.db, {
      runWithFileReferences: async (_projectId, _fileId, run) => run(false),
    }).insert(file);
    const service = createSqliteExtensionFilesAppService(store.db);
    const scope = {
      project_id: project.id,
      extension_instance_id: instances[0].id,
      scope_type: "resource",
      scope_id: "drawing",
    };
    await service.attach({ ...scope, file_id: file.id });
    expect(await service.list({ ...scope, extension_instance_id: instances[1].id })).toEqual([file]);
    expect(await service.getOwnedFile({ ...scope, extension_instance_id: instances[1].id, file_id: file.id })).toEqual({
      ...file,
      scope_type: "resource",
      scope_id: "drawing",
    });
  } finally {
    await store.close();
  }
});
