import type { DocumentStore, StorageOwner } from "pstdio-sync";
import { type AssetReference, assetReferenceSchema } from "pstdio-sync-contracts";
import type { createProjectionStatistics } from "./projection-statistics";
import type { NumberChange } from "./resource-number-repair";

export interface RecordStreamDependencies {
  statistics: ReturnType<typeof createProjectionStatistics>;
  /** Notifies owner watchers after downloaded records change. */
  changed: (recordIds?: readonly string[]) => void;
  numbersChanged?: (events: NumberChange[]) => void;
  /** The owner's metadata document, which remembers where each asset's ciphertext lives. */
  metadata: DocumentStore["transaction"];
}
export const createRecordStreamReferences = (owner: StorageOwner, deps: RecordStreamDependencies) => {
  const getMany = (hashes: string[]) =>
    deps.metadata(owner, async ({ document }) => {
      const saved = document.getMap("record-blobs");
      const references = new Map<string, AssetReference>();
      for (const sha256 of hashes) {
        const parsed = assetReferenceSchema.safeParse(saved.get(sha256));
        if (parsed.success) references.set(sha256, parsed.data);
      }
      return references;
    });
  const setMany = (references: AssetReference[]) =>
    deps.metadata(owner, async ({ document }) => {
      const saved = document.getMap("record-blobs");
      for (const reference of references) saved.set(reference.asset.sha256, reference);
    });
  // For each file, the blob of its saved reference that the relay confirmed it holds. Bounded by
  // the files like `record-blobs`; an entry leaves when the relay reports that blob missing.
  const held = (references: AssetReference[]) =>
    deps.metadata(owner, async ({ document }) => {
      const confirmed = document.getMap<string>("record-blobs-held");
      const blobIds = new Set<string>();
      for (const { asset, blobId } of references) if (confirmed.get(asset.sha256) === blobId) blobIds.add(blobId);
      return blobIds;
    });
  const hold = (references: AssetReference[]) =>
    deps.metadata(owner, async ({ document }) => {
      const confirmed = document.getMap<string>("record-blobs-held");
      // Only real changes are written, so frames read again do not grow the document.
      for (const { asset, blobId } of references)
        if (confirmed.get(asset.sha256) !== blobId) confirmed.set(asset.sha256, blobId);
    });
  const release = (blobIds: string[]) =>
    deps.metadata(owner, async ({ document }) => {
      const confirmed = document.getMap<string>("record-blobs-held");
      const missing = new Set(blobIds);
      for (const [sha256, blobId] of confirmed.entries()) if (missing.has(blobId)) confirmed.delete(sha256);
    });
  return {
    get: async (sha256: string) => (await getMany([sha256])).get(sha256),
    set: (reference: AssetReference) => setMany([reference]),
    getMany,
    setMany,
    held,
    hold,
    release,
  };
};
