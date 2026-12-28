import { createHash } from "node:crypto";
import type { createAssetBytesStorage } from "pst-storage";
import type { StorageOwner } from "pst-sync";
import type { GroupCommit } from "pst-sync/records";
import { type StorageCurrentGroup, type StorageSaveOutcome, storageLimits } from "pst-sync-contracts";
import type { createExtensionFileService } from "./extension-file-service";
import type { createProjectWork } from "./project-work";
import { blobId, blobMetadata, createBlobRow } from "./shared-files/blob-record";

type Files = ReturnType<typeof createExtensionFileService>;
type Bytes = ReturnType<typeof createAssetBytesStorage>;
type FileRecord = Parameters<ReturnType<typeof createBlobRow>>[1];
type Edit = GroupCommit["edits"][number];
interface Records {
  read(id: string): Promise<FileRecord & { revision: string }>;
  filePage(type: string, id: string | null, after?: string): FileRecord[];
  revision(): string;
  commitLocal(group: GroupCommit, at: string | undefined, signal?: AbortSignal): Promise<StorageSaveOutcome>;
}

// Local uploads need no resumable transfer registry. Only a verified immutable
// version can enter the journal. Failed writes leave no visible file reference.
async function publish(
  bytes: Bytes,
  owner: StorageOwner,
  data: Buffer | ReadableStream<Uint8Array>,
  signal: AbortSignal,
) {
  const operation = crypto.randomUUID();
  const hash = createHash("sha256");
  const source = Buffer.isBuffer(data) ? new Blob([new Uint8Array(data)]).stream() : data;
  const stream = source.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        hash.update(chunk);
        controller.enqueue(chunk);
      },
    }),
    { signal },
  );
  try {
    const byteLength = await bytes.append(owner, operation, 0, stream, signal);
    return await bytes.publish(
      owner,
      operation,
      { byteLength, sha256: hash.digest("hex"), mediaType: "application/octet-stream" },
      signal,
    );
  } catch (error) {
    await stream.cancel(error).catch(() => undefined);
    await bytes.removeTransfer(owner, operation).catch(() => undefined);
    throw error;
  }
}

export function localFiles(input: {
  owner: StorageOwner;
  instance: string;
  bytes: Bytes;
  db: Records;
  work: ReturnType<typeof createProjectWork>;
  installed: () => boolean;
}) {
  const { owner, instance, bytes, db, work, installed } = input;
  const project = owner.workbenchId;
  const check = () => {
    if (!work.canRead(project) || !installed()) throw Error("Unavailable file owner");
  };
  const valid = (ref: { project_id: string; extension_instance_id: string }) => {
    check();
    return (
      ref.project_id === project &&
      (ref.extension_instance_id === instance || ref.extension_instance_id === owner.extensionId)
    );
  };
  const row = createBlobRow(async () => {
    throw Error("Native text requires a document store");
  });
  const list: Files["list"] = async (ref) => {
    if (!valid(ref)) return null;
    const at = db.revision();
    const files = [];
    let after: string | undefined;
    for (;;) {
      const page = db.filePage(ref.scope_type, ref.scope_id, after);
      for (const record of page) {
        const file = await row(owner, record);
        if (file) files.push(file);
      }
      if (page.length < storageLimits.queryLimit) break;
      after = page.at(-1)!.recordId;
    }
    check();
    if (at !== db.revision()) throw Error("Files changed while listing");
    return files.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  };
  const service = (stage?: (edit: Edit, signal: AbortSignal) => void): Files => {
    const save = async (edit: Edit, signal: AbortSignal) => {
      signal.throwIfAborted();
      check();
      if (stage) stage(edit, signal);
      else await db.commitLocal({ operationId: crypto.randomUUID(), edits: [edit] }, undefined, signal);
    };
    const write = async (ref: Parameters<Files["upload"]>[0] | Parameters<Files["update"]>[0], signal: AbortSignal) => {
      const recordId = blobId("file_id" in ref ? ref.file_id : crypto.randomUUID());
      const current = await db.read(recordId);
      const now = new Date().toISOString();
      if ("file_id" in ref) {
        if (!(await row(owner, current))) return null;
      } else if (current.exists) throw Error("File already exists");
      const replace = {
        ...("file_id" in ref
          ? blobMetadata.parse(current.value)
          : { scopeId: ref.scope_id, scopeType: ref.scope_type, createdAt: now }),
        name: ref.file_name,
        mimeType: ref.mime_type ?? null,
        updatedAt: now,
      };
      const asset = await publish(bytes, owner, ref.data, signal);
      const expectedRevision = current.revision;
      await save({ recordId, expectedRevision, replace, asset, deleted: false }, signal);
      return row(owner, { recordId, value: replace, asset, exists: true, deleted: false });
    };
    const put = async (ref: Parameters<Files["upload"]>[0] | Parameters<Files["update"]>[0]) => {
      if (!valid(ref)) return null;
      return work.run(project, (signal) => write(ref, signal), ref.signal);
    };
    return {
      upload: (ref) => {
        if ("file_id" in ref) throw Error("Unexpected upload id");
        return put(ref);
      },
      update: put,
      async getOwnedFile(ref) {
        if (!valid(ref)) return null;
        return row(owner, await db.read(blobId(ref.file_id)));
      },
      list,
      async read(file, signal) {
        check();
        if (file.project_id !== project || file.extension_id !== owner.extensionId) throw Error("Unknown file owner");
        return bytes.open(owner, file.asset, signal);
      },
      async remove(ref, requestSignal) {
        if (!valid(ref)) return false;
        return work.run(
          project,
          async (signal) => {
            const record = await db.read(blobId(ref.file_id));
            if (!(await row(owner, record))) return false;
            await save(
              { recordId: record.recordId, expectedRevision: record.revision, deleted: true, asset: null },
              signal,
            );
            return true;
          },
          requestSignal,
        );
      },
    };
  };
  // A single scoped editor save can change one immutable file version and
  // its parent record. Authorize the combined group against the pre-command
  // snapshot so a stale worker can never overwrite a concurrent change.
  const edit = (parent: string, signal: AbortSignal, validate: (parent: Edit, file: Edit) => void) => {
    const at = db.revision();
    let staged: { edit: Edit; signal: AbortSignal } | undefined;
    let saved = false;
    const files = service((change, invocation) => {
      if (staged || saved) throw Error("Expected one file write");
      staged = { edit: change, signal: AbortSignal.any([signal, invocation]) };
    });
    const commit = async (group: StorageCurrentGroup) => {
      check();
      const change = structuredClone(group.edits[0]);
      const operationId = group.operationId;
      if (
        !staged ||
        saved ||
        group.edits.length !== 1 ||
        change?.recordId !== parent ||
        !change.expectedRevision ||
        !change.replace
      )
        throw Error("Expected the file's parent");
      if (db.revision() !== at) throw Error("Owner changed during file save");
      const { edit, signal: active } = staged;
      return work.run(
        project,
        async (lease) => {
          const current = await db.read(parent);
          if (!current.exists || current.deleted || current.revision !== change.expectedRevision) return null;
          validate(change, edit);
          const outcome = await db.commitLocal({ operationId, edits: [change, edit] }, at, lease);
          saved = true;
          return outcome;
        },
        active,
      );
    };
    return {
      files,
      commit,
      finish() {
        if (!saved) throw Error("Incomplete file save");
      },
    };
  };
  return { files: service(), edit };
}
