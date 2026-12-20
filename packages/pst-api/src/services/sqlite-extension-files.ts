import { checkLocalFile, openLocalFile } from "pst-storage";
import type { createSqliteAppLocalServices } from "../sqlite-app-local-services";
import type { createExtensionFileService, ExtensionFileServiceDeps } from "./extension-file-service";
import type { createFileService } from "./file-service";
import { createBlobOwnerResolver } from "./shared-files/blob-owner";

type Files = ReturnType<typeof createExtensionFileService>;
type Owned = Parameters<Files["getOwnedFile"]>[0];
type Local = ReturnType<typeof createSqliteAppLocalServices>;
type FileRow = Awaited<ReturnType<Local["extensionFilesDBService"]["list"]>>[number];

const metadata = (
  extension_id: string,
  { id, project_id, file_name, file_kind, mime_type, size_bytes, hash, created_at, updated_at }: FileRow,
) => {
  if (file_kind !== "extension" || !hash) throw new Error("Invalid local extension file metadata");
  return { id, project_id, extension_id, file_name, file_kind, mime_type, size_bytes, hash, created_at, updated_at };
};
export type LocalExtensionFile = ReturnType<typeof metadata>;

/** Only the local registry resolves extension file IDs. Never accept a path from a caller. */
export const createSqliteExtensionFileService = (
  app: Local,
  root: string,
  files: ReturnType<typeof createFileService>,
  beforeWrite: NonNullable<ExtensionFileServiceDeps["beforeWrite"]>,
) => {
  const resolve = createBlobOwnerResolver(app);
  const registry = app.extensionFilesDBService;
  const guard = app.filesDBService.withRemoval;
  const lookup = async (input: Owned) => {
    const resolved = await resolve(input);
    if (!resolved) return null;
    const row = await registry.getOwnedFile({ ...input, extension_instance_id: resolved.instanceId });
    return row ? { ...resolved, row } : null;
  };
  const getOwnedFile = async (input: Owned) => {
    const found = await lookup(input);
    return found ? metadata(found.owner.extensionId, found.row) : null;
  };
  const authorize = async (input: Owned) => {
    const found = await lookup(input);
    if (!found) return null;
    await beforeWrite({ project_id: input.project_id, extension_instance_id: found.instanceId });
    const current = await lookup(input);
    if (!current || current.instanceId !== found.instanceId || current.owner.extensionId !== found.owner.extensionId)
      throw new Error("Extension file owner changed");
    metadata(current.owner.extensionId, current.row);
    await checkLocalFile(root, current.row);
    return current;
  };
  return {
    getOwnedFile,
    async list(input: Parameters<Files["list"]>[0]) {
      const resolved = await resolve(input);
      if (!resolved) return null;
      const rows = await registry.list({ ...input, extension_instance_id: resolved.instanceId });
      return rows.map((file) => metadata(resolved.owner.extensionId, file));
    },
    async upload(input: Parameters<Files["upload"]>[0]) {
      const resolved = await resolve(input);
      if (!resolved) return null;
      const scope = {
        project_id: input.project_id,
        extension_instance_id: resolved.instanceId,
        scope_id: input.scope_id,
        scope_type: input.scope_type,
      };
      await beforeWrite(scope);
      const { project_id, file_name, data, mime_type, signal } = input;
      const file = await files.upload(
        { project_id, file_name, data, mime_type, signal, file_kind: "extension" },
        async (row) => {
          const current = await resolve(scope);
          if (current?.owner.extensionId !== resolved.owner.extensionId)
            throw new Error("Extension file owner changed");
          await registry.attach({ ...scope, file_id: row.id });
        },
      );
      return metadata(resolved.owner.extensionId, file);
    },
    update: (input: Parameters<Files["update"]>[0]) =>
      guard(input.file_id, async () => {
        const found = await authorize(input);
        if (!found) return null;
        input.signal?.throwIfAborted();
        const updated = await files.update(input.file_id, {
          data: input.data,
          extension: { file_name: input.file_name, mime_type: input.mime_type ?? null },
        });
        return updated ? metadata(found.owner.extensionId, updated) : null;
      }),
    remove: (input: Owned) =>
      guard(input.file_id, async () => {
        const found = await authorize(input);
        return found ? files.remove(input.file_id) : false;
      }),
    read: (file: LocalExtensionFile, signal?: AbortSignal) =>
      guard(file.id, async () => {
        signal?.throwIfAborted();
        const found = await lookup({
          project_id: file.project_id,
          extension_instance_id: file.extension_id,
          file_id: file.id,
        });
        if (
          !found ||
          found.owner.extensionId !== file.extension_id ||
          found.row.hash !== file.hash ||
          found.row.updated_at !== file.updated_at
        )
          throw new Error("File changed before read");
        return openLocalFile(root, found.row, signal);
      }),
  };
};
