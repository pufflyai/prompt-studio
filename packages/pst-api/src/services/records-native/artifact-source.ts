import type { Records } from "pst-api-contracts/extension-kernel";
import { type StorageOwner, StorageRevisionChangedError } from "pst-sync";
import { createArtifactsApi } from "./../../features/extensions/command-environment/artifacts";
import { resolveWorkspaceFilesPath } from "./../../features/extensions/command-environment/workspace-files";
import type { ExtensionsRouteDeps } from "./../../features/extensions/deps";
import { createPublicationStorageAccess } from "./../../features/extensions/publication/storage-access";
import { NativeDocumentSourceError } from "../native-documents/source-error";
import { requestHash } from "../records/identity";
import {
  artifactDocumentKind,
  artifactRecordKind,
  artifactTextDigest,
  fileValue,
  readArtifactEntry,
} from "../shared-files/artifact-storage";
import { storageObservationKey } from "../shared-files/storage-observation";
import { resolveRecordField } from "./source";

const unavailable = () =>
  new NativeDocumentSourceError(404, "native_document_source_unavailable", "The mounted text file is unavailable");
const incomplete = () =>
  new NativeDocumentSourceError(
    400,
    "native_document_source_invalid",
    "A text source must resolve its complete source bytes",
  );

export const bindArtifactDocument = async (
  records: Records,
  file: string,
  key: string,
  content: string,
  assertWritable?: () => Promise<void>,
) => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await records.get(file);
    const entry = await readArtifactEntry(records, file, row);
    if (!row || !entry.asset) throw unavailable();
    if (entry.document) {
      if (entry.document.key !== key) throw unavailable();
      if (entry.document.text !== content) throw incomplete();
      return entry.document.id;
    }
    if (entry.asset.sha256 !== artifactTextDigest(content) || entry.asset.byteLength !== Buffer.byteLength(content))
      throw incomplete();
    // The same offline file generation resolves to the same editor on every device.
    const id = `artifact-document:${requestHash([file, key, fileValue.parse(row.value).change])}`;
    await assertWritable?.();
    const result = await records.commit({
      operationId: records.ids.create(),
      conditional: true,
      observed: row.at,
      localGuards: [
        { id: file, at: row.at },
        { id, at: null },
      ],
      edits: [
        { id: file, kind: artifactRecordKind, set: { "/documentId": id } },
        { id, kind: artifactDocumentKind, replace: { file, key, text: content } },
      ],
    });
    if (result.state !== "refused") return id;
  }
  throw new StorageRevisionChangedError();
};

export class ArtifactObservationChanged extends StorageRevisionChangedError {}

export const resolveArtifactField = async (
  deps: ExtensionsRouteDeps,
  owner: StorageOwner,
  source: { mount: string; path: string },
  file: string,
  documentKey: string,
  observation?: { content: string; versions: Record<string, string> },
) => {
  const { workbenchId: projectId, extensionId } = owner;
  const service = deps.recordsService;
  if (!service || !observation) throw unavailable();
  const { content, versions } = observation;
  const snapshot = await deps.extensionRuntimeCatalog.get(projectId);
  const enabled = snapshot.enabledSources.find(({ installedSource }) => installedSource.extension_id === extensionId);
  if (!enabled) throw unavailable();
  const access = createPublicationStorageAccess(deps, {
    projectId,
    extensionId,
    extensionInstanceId: enabled.instance.id,
    source: enabled.installedSource,
  });
  const records = service.forOwner({ projectId, ownerId: extensionId });
  const resolve = async () => {
    const id = await bindArtifactDocument(records, file, documentKey, content, access.write);
    return resolveRecordField(service, owner, { recordId: id, documentKey, field: "/text" }, { content, versions: {} });
  };
  const address = await resolve().catch(async (error) => {
    // A peer can commit between the provider's read, binding and field validation.
    // Only an observed change distinguishes that race from a partial response.
    if (!(error instanceof NativeDocumentSourceError) || error.code !== "native_document_source_invalid") throw error;
    const observed = versions[storageObservationKey(owner, file)];
    if (observed === undefined) throw error;
    const current = await readArtifactEntry(records, file, await records.get(file));
    if (current.document?.key === documentKey && current.revision !== observed) throw new ArtifactObservationChanged();
    throw error;
  });
  return {
    ...address,
    fileProjection: {
      content,
      project: async (signal: AbortSignal) => {
        signal.throwIfAborted();
        await access.write();
        const api = createArtifactsApi(
          (mode) => resolveWorkspaceFilesPath(deps, { projectId }, mode),
          {
            projectId,
            extensionId,
            name: extensionId,
            artifactMounts: snapshot.runtime.artifactMounts,
            signal,
            assertWritable: access.write,
            onWrite: (...write) => deps.artifactMountWrites.record(...write),
          },
          deps,
        );
        // A point read reconciles the live document with its journal and refuses divergent disk edits.
        return api.mount(source.mount).readText(source.path);
      },
    },
  };
};
