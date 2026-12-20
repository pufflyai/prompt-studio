import { recordFileGroup } from "pst-api-contracts/extension-host";
import type { RecordFileScope, RecordFilesApi } from "pst-api-contracts/extension-kernel";
import type { CommandRunnerEnvironment } from "pst-extensions";
import type { ExtensionsRouteDeps } from "../deps";

type ExtensionFileRow = NonNullable<Awaited<ReturnType<ExtensionsRouteDeps["extensionFileService"]["getOwnedFile"]>>>;

const extensionFileUrl = (projectId: string, extensionInstanceId: string, fileId: string) =>
  `/v1/projects/${encodeURIComponent(projectId)}/extensions/${encodeURIComponent(extensionInstanceId)}/files/${encodeURIComponent(fileId)}/content`;

const toExtensionBlobRef = (projectId: string, _extensionInstanceId: string, file: ExtensionFileRow) => ({
  id: file.id,
  name: file.file_name,
  mimeType: file.mime_type,
  size: file.size_bytes,
  hash: file.hash,
  url: extensionFileUrl(projectId, file.extension_id, file.id),
  createdAt: file.created_at,
  updatedAt: file.updated_at,
});

const toBuffer = (data: Uint8Array | ArrayBuffer) =>
  Buffer.from(data instanceof Uint8Array ? data : new Uint8Array(data));

export const createExtensionBlobsApi = (
  deps: Pick<ExtensionsRouteDeps, "extensionFileService">,
  input: {
    extensionInstanceId: string;
    extensionId: string;
    projectId: string;
    signal?: AbortSignal;
    scopeType: string;
    scopeId: string | null;
  },
): CommandRunnerEnvironment["storage"]["files"] => ({
  async update(id, fileInput) {
    const file = await deps.extensionFileService.update({
      project_id: input.projectId,
      extension_instance_id: input.extensionInstanceId,
      file_id: id,
      file_name: fileInput.name,
      data: toBuffer(fileInput.data),
      mime_type: fileInput.mimeType ?? null,
      signal: input.signal,
    });
    if (!file) throw new Error(`Extension file not found: ${id}`);
    return toExtensionBlobRef(input.projectId, input.extensionInstanceId, file);
  },
  async put(fileInput) {
    const file = await deps.extensionFileService.upload({
      project_id: input.projectId,
      extension_instance_id: input.extensionInstanceId,
      scope_type: input.scopeType,
      scope_id: input.scopeId,
      file_name: fileInput.name,
      data: toBuffer(fileInput.data),
      signal: input.signal,
      mime_type: fileInput.mimeType ?? null,
    });
    if (!file) throw new Error(`Extension instance not found: ${input.extensionInstanceId}`);
    return toExtensionBlobRef(input.projectId, input.extensionInstanceId, file);
  },
  async get(id) {
    input.signal?.throwIfAborted();
    const file = await deps.extensionFileService.getOwnedFile({
      project_id: input.projectId,
      extension_instance_id: input.extensionInstanceId,
      file_id: id,
    });
    input.signal?.throwIfAborted();
    return file ? toExtensionBlobRef(input.projectId, input.extensionInstanceId, file) : undefined;
  },
  async getBytes(id) {
    input.signal?.throwIfAborted();
    const file = await deps.extensionFileService.getOwnedFile({
      project_id: input.projectId,
      extension_instance_id: input.extensionInstanceId,
      file_id: id,
    });
    if (!file) throw new Error(`Extension file not found: ${id}`);
    input.signal?.throwIfAborted();
    return new Uint8Array(await new Response(await deps.extensionFileService.read(file, input.signal)).arrayBuffer());
  },
  async list() {
    input.signal?.throwIfAborted();
    const files = await deps.extensionFileService.list({
      project_id: input.projectId,
      extension_instance_id: input.extensionInstanceId,
      scope_type: input.scopeType,
      scope_id: input.scopeId,
    });
    if (!files) throw new Error(`Extension instance not found: ${input.extensionInstanceId}`);
    input.signal?.throwIfAborted();
    return files.map((file) => toExtensionBlobRef(input.projectId, input.extensionInstanceId, file));
  },
  async delete(id) {
    await deps.extensionFileService.remove({
      project_id: input.projectId,
      extension_instance_id: input.extensionInstanceId,
      file_id: id,
    });
  },
  urlFor(id) {
    return extensionFileUrl(input.projectId, input.extensionId, id);
  },
});

export const createRecordFilesApi = (
  deps: Parameters<typeof createExtensionBlobsApi>[0],
  input: Omit<Parameters<typeof createExtensionBlobsApi>[1], "scopeType" | "scopeId">,
) => {
  const group = (scope?: RecordFileScope) =>
    createExtensionBlobsApi(deps, {
      ...input,
      ...(recordFileGroup(scope) ?? { scopeType: "project", scopeId: input.projectId }),
    });
  const api: RecordFilesApi = {
    ...group(),
    async put(file, scope) {
      return group(scope).put(file);
    },
    async list(scope) {
      return group(scope).list();
    },
  };
  return api;
};
