import type { JsonObject, RecordState } from "../core/types";
import { canonicalOf } from "../engine/state";
import type { StoreReadView } from "../store/store";
import type { PendingEntry } from "../store/types";
import { nativeEvidenceScope, nativeHash } from "./binding";
import { captureNativeConditions, needsNativeConditionWitness } from "./condition-witness";
import { nativeInventory } from "./metadata";
import { nativeMetadataTypes } from "./metadata-types";
import { nativeSaveIdentity } from "./save-identity";

export interface NativePublicationTarget {
  stateId: string;
  epoch: number;
  manifest: JsonObject;
  manifestBytesHash: string;
  /** Actual immutable reset snapshot, with an explicit entry for each requested absent address. */
  records(ids: readonly string[]): ReadonlyMap<string, RecordState | undefined>;
}
export type NativeDestructiveTarget = Omit<NativePublicationTarget, "stateId"> & { stateId: string | null };

export const captureNativePublication = (read: StoreReadView, target: NativeDestructiveTarget) => {
  const allRows = nativeMetadataTypes.flatMap((type) => [...nativeInventory(read, type)]);
  const rows = allRows.filter((row) => row.type !== "native-publish-intent");
  const scopes = new Map(
    allRows
      .filter((row) => row.type !== "native-terminal-record")
      .map((row) => {
        const scope = { field: row.binding, localAuthorityId: row.localAuthorityId };
        return [nativeEvidenceScope(scope), scope] as const;
      }),
  );
  const carriers = rows.filter((row) => row.type === "native-carrier");
  const queued = carriers.length
    ? new Map(read.pending().map((entry) => [entry.save.id, entry]))
    : new Map<string, PendingEntry>();
  const current = carriers.flatMap((carrier) => {
    const entry = queued.get(carrier.id) ?? read.nativeRetainedPending(carrier.id);
    if (!entry) return [];
    if (nativeSaveIdentity(entry.save).saveHash !== carrier.body.saveHash)
      throw new Error("Native publication cannot change a current authoritative body");
    const condition = needsNativeConditionWitness(entry.save) ? captureNativeConditions(read, entry.save) : undefined;
    return [{ carrier, entry, condition }];
  });
  const ids = [
    ...new Set(
      [...scopes.values()]
        .map((scope) => scope.field.itemId)
        .concat(current.flatMap(({ entry }) => entry.save.changes.map((change) => change.id))),
    ),
  ].sort();
  const found = read.getMany(ids.map((id) => ({ id })));
  const oldRecords = ids.map((id) => [id, canonicalOf(found.get(id)) ?? null] as const);
  const targetFound = ids.length ? target.records(ids) : new Map<string, RecordState | undefined>();
  for (const id of ids) if (!targetFound.has(id)) throw new Error("Native target snapshot omitted a requested address");
  const targetRecords = ids.map((id) => [id, structuredClone(targetFound.get(id) ?? null)] as const);
  const meta = read.meta();
  const previous = { epoch: meta.epoch, sequence: meta.appliedSeq, position: meta.appliedPos, manifest: meta.manifest };
  const targetValue = {
    stateId: target.stateId,
    epoch: target.epoch,
    manifest: structuredClone(target.manifest),
    manifestBytesHash: target.manifestBytesHash,
  };
  const targetDigest = nativeHash(JSON.stringify({ ...targetValue, targetRecords }));
  const token = nativeHash(
    JSON.stringify({
      previous,
      scopeKeys: [...scopes.keys()].sort(),
      rows,
      oldRecords,
      current: current.map(({ entry }) => ({
        id: entry.save.id,
        batch: entry.batch,
        hash: nativeSaveIdentity(entry.save).saveHash,
      })),
      targetDigest,
    }),
  );
  const currentByScope = new Map<string, typeof current>();
  for (const item of current) {
    const key = nativeEvidenceScope({ field: item.carrier.binding, localAuthorityId: item.carrier.localAuthorityId });
    const group = currentByScope.get(key) ?? [];
    group.push(item);
    currentByScope.set(key, group);
  }
  return {
    scopes,
    carriers,
    current,
    oldRecords,
    targetRecords,
    oldById: new Map(oldRecords),
    targetById: new Map(targetRecords),
    currentByScope,
    previous,
    targetValue,
    targetDigest,
    token,
  };
};
