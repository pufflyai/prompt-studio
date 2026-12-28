import { NativeSourcePendingError, type StorageOwner } from "pst-sync";
import { type NativeRecordSources, nativeTextAssetKey, storageRecordId } from "pst-sync/records";
import type { StorageRecord } from "pst-sync-contracts";
import { z } from "zod";
import { blobHash } from "./file-state";

export const blobMetadata = z.strictObject({
  name: z.string(),
  mimeType: z.string().nullable(),
  scopeType: z.string(),
  scopeId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const blobId = (id: string) => storageRecordId(["blob-file"], id);

export const createBlobRow =
  (readText: (owner: StorageOwner, fileId: string) => Promise<string>) =>
  async (
    owner: StorageOwner,
    record: Pick<StorageRecord, "recordId" | "value" | "asset" | "exists" | "deleted"> & {
      nativeSources?: NativeRecordSources;
    },
  ) => {
    if (!record.exists || record.deleted || !record.asset) return null;
    const value = blobMetadata.parse(record.value);
    const identity = JSON.parse(record.recordId) as string[];
    if (identity.length !== 2 || identity[0] !== "blob-file") throw new Error("Invalid blob file identity");
    const nativeDocumentKey = nativeTextAssetKey(record);
    let content: Blob | undefined;
    if (nativeDocumentKey) {
      try {
        content = new Blob([await readText(owner, nativeDocumentKey)]);
      } catch (error) {
        if (!(error instanceof NativeSourcePendingError)) throw error;
      }
    }
    return {
      id: identity[1]!,
      project_id: owner.workbenchId,
      extension_id: owner.extensionId,
      file_name: value.name,
      file_kind: "extension",
      mime_type: value.mimeType,
      size_bytes: content?.size ?? record.asset.byteLength,
      hash: content ? await blobHash(content) : record.asset.sha256,
      created_at: value.createdAt,
      updated_at: value.updatedAt,
      asset: record.asset,
      nativeContent: content,
      nativeDocumentKey,
    };
  };
