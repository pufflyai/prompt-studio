import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { StorageOwner } from "pst-sync";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";
import { NativeDocumentSourceError } from "../native-documents/source-error";
import { projectionDigest } from "../record-storage/projection-checkpoint";
import { ProjectionRecoveryError, type RecordProjectionAddress } from "../record-storage/projections";
import type { NativeExtensionFile } from "../sqlite-extension-files";
import { resolveRecordField } from "./source";

const unavailable = () =>
  new NativeDocumentSourceError(409, "source_retired", "The attachment source is no longer available");
const conflict = () => new ProjectionRecoveryError("The attachment and its collaborative text both changed");

// A blob has two durable copies. Compare both against the last installed hash.
// A pending checkpoint can be settled only when the file is exactly the old or new copy.
export const resolveBlobField = async (
  deps: ExtensionsRouteDeps,
  owner: StorageOwner,
  documentKey: string,
  fileId: string,
  observed?: string,
) => {
  const { recordsService: service, recordProjections: projections, extensionFileService: files } = deps;
  if (!service || !projections || !("withNativeFile" in files)) throw unavailable();
  const scope = { projectId: owner.workbenchId, ownerId: canonicalExtensionId(owner.extensionId) };
  const target = { project_id: scope.projectId, extension_instance_id: scope.ownerId, file_id: fileId };
  const records = service.forOwner(scope);
  const id = `document:${documentKey}`;
  const field = "/text";
  const read = async () => {
    const row = await records.get(id);
    if (
      row &&
      (row.kind !== "document" ||
        typeof row.value.text !== "string" ||
        (row.value.blobId !== undefined && row.value.blobId !== fileId))
    )
      throw unavailable();
    return row;
  };
  const bind = async (content: string, previous?: Awaited<ReturnType<typeof read>>) => {
    const result = await records.commit({
      operationId: records.ids.create(),
      conditional: true,
      localGuards: [{ id, at: previous?.at ?? null }],
      edits: [{ id, kind: "document", replace: { ...previous?.value, blobId: fileId, text: content } }],
    });
    if (result.state === "refused") throw conflict();
  };
  const current = async () => {
    const row = await read();
    if (row?.value.blobId !== fileId) throw unavailable();
    const value = await service.nativeField(scope, id, field);
    if (!value || value.content !== row.value.text) throw conflict();
    return value;
  };
  const baseline = async (address: RecordProjectionAddress, file: NativeExtensionFile, signal?: AbortSignal) => {
    let saved = await projections.read(address, signal);
    if (saved?.pending) {
      const token = saved.pending.sha256;
      const settled =
        (await projections.complete(address, token, file.hash, signal)) ||
        (await projections.cancel(address, token, file.hash, signal));
      if (!settled) throw conflict();
      saved = await projections.read(address, signal);
    }
    return saved?.baseline;
  };
  type Baseline = Awaited<ReturnType<typeof baseline>>;
  const importFile = async (file: NativeExtensionFile, saved: Baseline, project: boolean) => {
    const row = await read();
    if (!row || row.value.blobId === undefined) {
      if (saved || project) throw unavailable();
      if (row && row.value.text !== file.content) throw conflict();
      return bind(file.content, row);
    }
    if (row.value.text === file.content || saved?.contentSha256 === file.hash) return;
    if (!saved || project || projectionDigest(String(row.value.text)) !== saved.contentSha256) throw conflict();
    await bind(file.content, row);
  };
  const publish = async (
    address: RecordProjectionAddress,
    file: NativeExtensionFile,
    saved: Baseline,
    project: boolean,
    signal?: AbortSignal,
  ) => {
    const value = await current();
    const checkpoint = {
      generation: value.binding.lifetime,
      revision: value.revision,
      contentSha256: projectionDigest(value.content),
      state: null,
    };
    if (value.content === file.content) {
      if (saved?.revision !== value.revision || saved.contentSha256 !== file.hash)
        await projections.recordInstalled(address, checkpoint, signal);
    } else if (project && saved?.contentSha256 === file.hash) {
      const pending = await projections.begin(address, checkpoint, signal);
      signal?.throwIfAborted();
      await file.write(Buffer.from(value.content));
      if (!(await projections.complete(address, pending.sha256, checkpoint.contentSha256, signal))) throw conflict();
    } else if (!saved || saved.contentSha256 !== file.hash) throw conflict();
    return value.content;
  };
  const reconcile = (project: boolean, signal?: AbortSignal) =>
    files.withNativeFile(target, async (file) => {
      signal?.throwIfAborted();
      if (!project && observed !== undefined && file.content !== observed)
        throw new NativeDocumentSourceError(
          400,
          "native_document_source_invalid",
          "A text source must resolve its complete source bytes",
        );
      const address = { owner: scope, itemId: id, textPath: field, root: file.root, path: file.path };
      const saved = await baseline(address, file, signal);
      await importFile(file, saved, project);
      return publish(address, file, saved, project, signal);
    });
  const content = await reconcile(false);
  return {
    ...(await resolveRecordField(service, owner, { recordId: id, documentKey, field }, { content, versions: {} })),
    fileProjection: {
      content,
      project: async (signal: AbortSignal) => {
        await reconcile(true, signal);
      },
    },
  };
};
