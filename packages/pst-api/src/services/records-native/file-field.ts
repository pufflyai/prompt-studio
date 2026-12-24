import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import { type StorageOwner, StorageRevisionChangedError } from "pst-sync";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";
import { NativeDocumentSourceError } from "../native-documents/source-error";
import { projectionDigest } from "../record-storage/projection-checkpoint";
import { ProjectionRecoveryError, type RecordProjectionAddress } from "../record-storage/projections";
import type { NativeExtensionFile } from "../sqlite-extension-files";
import { resolveRecordField } from "./source";

import { outsideTextEdits } from "./workspace-change";
export class RetryWorkspaceProjection extends Error {}
type PhysicalCopy = NativeExtensionFile & {
  workspace?: {
    write(data: Buffer, beforeWrite: (revision: string) => Promise<void>): Promise<void>;
    read(): Promise<string>;
  };
};
const conflict = () => new ProjectionRecoveryError("The file and its collaborative text both changed");

interface Source {
  identity: { field: "blobId" | "workspaceKey"; value: string };
  observed?: string;
  unavailable(): NativeDocumentSourceError;
  withFile<T>(run: (file: PhysicalCopy) => Promise<T>, signal?: AbortSignal): Promise<T>;
}

// Compare the installed copy and the text field against their last common
// checkpoint. Only exact old or new bytes can settle an interrupted write.
export const resolveFileField = async (
  deps: ExtensionsRouteDeps,
  owner: StorageOwner,
  documentKey: string,
  source: Source,
) => {
  const { recordsService: service, recordProjections: projections } = deps;
  const { identity, observed, unavailable } = source;
  if (!service || !projections) throw unavailable();
  const scope = { projectId: owner.workbenchId, ownerId: canonicalExtensionId(owner.extensionId) };
  const records = service.forOwner(scope);
  const id = `document:${documentKey}`;
  const field = "/text";
  const read = async () => {
    const row = await records.get(id);
    if (
      row &&
      (row.kind !== "document" ||
        typeof row.value.text !== "string" ||
        row.value[identity.field === "blobId" ? "workspaceKey" : "blobId"] !== undefined ||
        (row.value[identity.field] !== undefined && row.value[identity.field] !== identity.value))
    )
      throw unavailable();
    return row;
  };
  const bind = async (content: string, previous?: Awaited<ReturnType<typeof read>>) => {
    const result = await records.commit({
      operationId: records.ids.create(),
      conditional: true,
      localGuards: [{ id, at: previous?.at ?? null }],
      edits: [
        { id, kind: "document", replace: { ...previous?.value, [identity.field]: identity.value, text: content } },
      ],
    });
    if (result.state === "refused") throw conflict();
  };
  const current = async () => {
    const row = await read();
    if (row?.value[identity.field] !== identity.value) throw unavailable();
    const value = await service.nativeField(scope, id, field);
    if (!value || value.content !== row.value.text) throw conflict();
    return value;
  };
  const baseline = async (address: RecordProjectionAddress, file: PhysicalCopy, signal?: AbortSignal) => {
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
  let imported = false;
  const importFile = async (file: PhysicalCopy, saved: Baseline, project: boolean) => {
    const row = await read();
    if (!row || row.value[identity.field] === undefined) {
      if (saved || project) throw unavailable();
      if (row && row.value.text !== file.content) throw conflict();
      return bind(file.content, row);
    }
    if (row.value.text === file.content || saved?.contentSha256 === file.hash) return;
    if (!saved || project || projectionDigest(String(row.value.text)) !== saved.contentSha256) throw conflict();
    await bind(file.content, row);
    imported = identity.field === "workspaceKey";
  };
  // Only reconcile a proven pre-write rejection. A crash or error once the
  // checkpoint exists must still settle against exact original or new bytes.
  const reconcileOutside = async (
    address: RecordProjectionAddress,
    file: PhysicalCopy,
    saved: NonNullable<Baseline>,
    local: string,
    rejectedRevision: string,
    signal?: AbortSignal,
  ) => {
    if (!file.workspace || identity.field !== "workspaceKey") throw conflict();
    const outside = await file.workspace.read();
    if (projectionDigest(outside) !== rejectedRevision) throw conflict();
    const edits = outsideTextEdits(file.content, local, outside);
    const row = await read();
    if (!edits || !row || row.value.text !== local || row.value.workspaceKey !== identity.value) throw conflict();
    signal?.throwIfAborted();
    const result = await records.commit({
      operationId: records.ids.create(),
      conditional: true,
      localGuards: [{ id, at: row.at }],
      edits: [{ id, kind: "document", text: { [field]: edits } }],
    });
    if (result.state === "refused" || (await file.workspace.read()) !== outside) throw conflict();
    await projections.recordInstalled(
      address,
      {
        generation: saved.generation,
        revision: saved.revision,
        contentSha256: rejectedRevision,
        state: null,
      },
      signal,
    );
    throw new RetryWorkspaceProjection();
  };
  const writeCopy = async (
    address: RecordProjectionAddress,
    file: PhysicalCopy,
    saved: NonNullable<Baseline>,
    content: string,
    checkpoint: { generation: string; revision: string; contentSha256: string; state: null },
    signal?: AbortSignal,
  ) => {
    let token: string | undefined;
    let rejected: string | undefined;
    const begin = async (revision: string) => {
      if (token || rejected) throw conflict();
      if (revision !== file.hash) {
        rejected = revision;
        throw new StorageRevisionChangedError();
      }
      token = (await projections.begin(address, checkpoint, signal)).sha256;
      signal?.throwIfAborted();
    };
    const bytes = Buffer.from(content);
    if (!file.workspace) {
      await begin(file.hash);
      await file.write(bytes);
    } else {
      try {
        await file.workspace.write(bytes, begin);
      } catch (error) {
        if (!token && rejected && error instanceof StorageRevisionChangedError)
          await reconcileOutside(address, file, saved, content, rejected, signal);
        throw error;
      }
    }
    if (!token || !(await projections.complete(address, token, checkpoint.contentSha256, signal))) throw conflict();
  };
  const publish = async (
    address: RecordProjectionAddress,
    file: PhysicalCopy,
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
      // An outside edit has already changed the file. The owning extension still
      // needs the guarded callback to project secondary effects of that change.
      if (project && imported) await file.write(Buffer.from(value.content));
      if (saved?.revision !== value.revision || saved.contentSha256 !== file.hash)
        await projections.recordInstalled(address, checkpoint, signal);
    } else if (project && saved?.contentSha256 === file.hash) {
      await writeCopy(address, file, saved, value.content, checkpoint, signal);
    } else if (!saved || saved.contentSha256 !== file.hash) throw conflict();
    return value.content;
  };
  const reconcile = (project: boolean, signal?: AbortSignal) =>
    source.withFile(async (file) => {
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
    }, signal);
  const content = await reconcile(false);
  return {
    ...(await resolveRecordField(service, owner, { recordId: id, documentKey, field }, { content, versions: {} })),
    fileProjection: {
      content,
      imported,
      project: async (signal: AbortSignal) => {
        await reconcile(true, signal);
      },
    },
  };
};
