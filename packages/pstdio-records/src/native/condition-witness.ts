import { conflicts, emptyRecord } from "../core/merge";
import type { Save, Stamps } from "../core/types";
import { canonicalOf } from "../engine/state";
import type { StoreReadView } from "../store/store";
import { nativeHash } from "./binding";
import type { NativeEvidenceRef } from "./evidence-types";
import { nativeSaveIdentity } from "./save-identity";

interface ConditionRecord {
  id: string;
  kind: string | null;
  deleted: boolean;
  stamps: Stamps;
}
export interface NativeConditionWitness {
  format: 1;
  saveId: string;
  bodyHash: string;
  changesHash: string;
  epoch: number;
  capturedAtPosition: number;
  records: ConditionRecord[];
}
export interface NativeConditionReference {
  file: NativeEvidenceRef;
  bodyHash: string;
  readHash: string;
  epoch: number;
}

/** Plain-path proof is required for the complete atomic body, including every other changed item. */
export const needsNativeConditionWitness = (save: Save) =>
  !!save.conditional ||
  save.changes.some((change) => !!change.del || !!change.set || !!change.unset?.length || !!change.pbase);

export const captureNativeConditions = (read: Pick<StoreReadView, "getMany" | "meta">, save: Save) => {
  const identity = nativeSaveIdentity(save);
  const current = read.getMany(save.changes.map(({ id }) => ({ id })));
  const records = [...new Set(save.changes.map((change) => change.id))].sort().map((id) => {
    const record = canonicalOf(current.get(id));
    return {
      id,
      kind: record?.kind ?? null,
      deleted: record?.deleted ?? false,
      stamps: structuredClone(record?.stamps ?? {}),
    };
  });
  return {
    format: 1,
    saveId: save.id,
    bodyHash: identity.saveHash,
    changesHash: identity.changesHash,
    epoch: read.meta().epoch,
    capturedAtPosition: read.meta().appliedPos,
    records,
  } satisfies NativeConditionWitness;
};

/** Unrelated canonical progress does not change an unchanged relevant read set. */
export const nativeConditionReadHash = (witness: NativeConditionWitness) =>
  nativeHash(
    JSON.stringify({
      bodyHash: witness.bodyHash,
      changesHash: witness.changesHash,
      epoch: witness.epoch,
      records: witness.records,
    }),
  );

/** Factual old-position conflicts only. This never authors a public refusal or a new continuation. */
export const nativeConditionConflicts = (witness: NativeConditionWitness, save: Save) => {
  if (nativeSaveIdentity(save).saveHash !== witness.bodyHash)
    throw new Error("Native conditional witness identifies a different atomic body");
  const records = new Map(witness.records.map((record) => [record.id, record]));
  const kinds = new Map<string, string>();
  return save.changes.flatMap((change) => {
    const record = records.get(change.id);
    if (!record) throw new Error("Native conditional witness is missing an affected item");
    const previousKind = kinds.get(change.id) ?? record.kind;
    if (previousKind && previousKind !== change.kind) return [{ id: change.id, path: "#kind" }];
    kinds.set(change.id, previousKind ?? change.kind);
    if (!record.kind) return [];
    const state = { ...emptyRecord(record.id, record.kind), deleted: record.deleted, stamps: record.stamps };
    return conflicts(state, change, save).map((path) => ({ id: change.id, path }));
  });
};
