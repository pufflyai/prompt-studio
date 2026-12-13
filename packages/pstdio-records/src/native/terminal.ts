import { bucketOf } from "../core/ids";
import type { RecordState } from "../core/types";
import { canonicalOf } from "../engine/state";
import type { StoreReadView } from "../store/store";
import { BUCKETS, type CommitBatch } from "../store/types";
import { type NativeRecordAddress, nativeHash, nativeRecordAddress } from "./binding";
import { NativeOverlay, nativeInventory, readNative } from "./metadata";
import type { NativeTerminalRecord } from "./metadata-types";

export const nativeTerminalRecord = (read: Pick<StoreReadView, "staged">, record: NativeRecordAddress) => {
  const key = nativeRecordAddress(record);
  return readNative(read, "native-terminal-record", key, key);
};

/** A canonical tombstone is the only source of this fact. No graph or protected key is read. */
export const observeNativeTerminal = (
  overlay: NativeOverlay,
  binding: NativeRecordAddress,
  canonical: RecordState | undefined,
  epoch: number,
) => {
  if (!canonical?.deleted) return;
  const record = {
    projectId: binding.projectId,
    spaceKey: binding.spaceKey,
    ownerId: binding.ownerId,
    itemId: binding.itemId,
  };
  const id = nativeRecordAddress(record);
  if (overlay.get("native-terminal-record", id, id)) return;
  const row: NativeTerminalRecord = {
    format: 1,
    type: "native-terminal-record",
    id,
    revision: 1,
    record,
    kind: canonical.kind,
    epoch,
    position: canonical.rev,
    tombstoneHash: nativeHash(JSON.stringify([canonical.id, canonical.kind, canonical.rev, canonical.stamps])),
  };
  overlay.put(row);
};

const plannedOverlay = (read: StoreReadView, batch: CommitBatch) => {
  const overlay = new NativeOverlay(read);
  for (const stage of batch.stagedAdd ?? []) if (stage.native) overlay.put(stage.native);
  for (const stage of batch.stagedRemove ?? [])
    if (read.staged(stage.owner, stage.operation)?.native?.type === "native-terminal-record")
      throw new Error("Native terminal facts require drained space teardown");
  return overlay;
};

const preserveCleared = (read: StoreReadView, batch: CommitBatch, reset: boolean, overlay: NativeOverlay) => {
  for (const source of nativeInventory(read, "native-source")) {
    if (!reset && !batch.clearBuckets!.includes(bucketOf(source.binding.itemId, BUCKETS))) continue;
    observeNativeTerminal(overlay, source.binding, canonicalOf(read.get(source.binding.itemId)), read.meta().epoch);
  }
};

/** Fixed-purpose Store boundary, including direct reset/clear. Auxiliary evidence never gates generic traffic. */
export const preserveNativeTerminals = (read: StoreReadView, batch: CommitBatch, reset: boolean) => {
  const overlay = plannedOverlay(read, batch);
  const epoch = read.meta().epoch;
  const puts = new Map((batch.puts ?? []).map((record) => [record.id, record]));
  for (const [id, record] of puts)
    if (canonicalOf(record)?.deleted)
      for (const source of overlay.rows("native-source", id))
        observeNativeTerminal(overlay, source.binding, canonicalOf(record), batch.meta?.epoch ?? epoch);
  if (reset || batch.clearBuckets?.length) preserveCleared(read, batch, reset, overlay);
  const patch = overlay.patch();
  if (!patch.stagedAdd?.length) return batch;
  const stages = new Map(
    (batch.stagedAdd ?? []).map((stage) => [JSON.stringify([stage.owner, stage.operation]), stage]),
  );
  for (const stage of patch.stagedAdd) stages.set(JSON.stringify([stage.owner, stage.operation]), stage);
  return { ...batch, stagedAdd: [...stages.values()] };
};
