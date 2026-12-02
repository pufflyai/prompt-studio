import type { Json, StorageRecord, StorageRecordIndex } from "pstdio-sync-contracts";

// Physical addresses have the same encoded item-ID suffix in both namespaces.
export const indexedRecordValue = (
  index: Pick<StorageRecordIndex, "legacyRecordPrefix">,
  record: { recordId: string; value: Json },
) =>
  index.legacyRecordPrefix && record.recordId.startsWith(index.legacyRecordPrefix)
    ? ((record.value as { value: Json } | null)?.value ?? null)
    : record.value;

const liveAddresses = new WeakMap<StorageRecord[], Set<string>>();
export const indexedRecordMatches = (index: StorageRecordIndex, record: StorageRecord, records: StorageRecord[]) => {
  if (!index.prefix) return true;
  if (index.legacyRecordPrefix && record.recordId.startsWith(index.legacyRecordPrefix)) return true;
  if (!record.recordId.startsWith(index.prefix)) return false;
  if (!index.legacyRecordPrefix) return true;
  let live = liveAddresses.get(records);
  if (!live) {
    live = new Set(records.filter((row) => !row.deleted).map((row) => row.recordId));
    liveAddresses.set(records, live);
  }
  return !live.has(index.legacyRecordPrefix + record.recordId.slice(index.prefix.length));
};
