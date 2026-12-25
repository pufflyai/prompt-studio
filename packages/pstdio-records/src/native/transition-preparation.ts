import { bucketOf } from "../core/ids";
import { type Adoption, validateAdoptionRecord } from "../engine/adoption";
import { canonicalOf } from "../engine/state";
import type { Store, StoreReadView } from "../store/store";
import { BUCKETS } from "../store/types";
import { nativeHash } from "./binding";
import type { NativeEvidenceFiles } from "./evidence-files";
import { type NativeOverlay, nativeFieldAddress } from "./metadata";
import { type NativeTransition, nativeMetadataTypes } from "./metadata-types";
import { captureNativePublication, type NativeDestructiveTarget } from "./publication-snapshot";
import { NativeProofUnavailable, NativeResources } from "./resources";
import { prepareNativeScopeWitness } from "./transition-witness";

/** Fixed-purpose structural check; foreign authority carriers do not disappear with the current signer. */
export const hasNativeTransitionState = (read: StoreReadView) =>
  nativeMetadataTypes.some(
    (type) => type !== "native-terminal-record" && read.nativeMetadataInventoryPage(type).length > 0,
  );

export const adoptionTarget = (store: Store, input: Adoption) => {
  const rows = new Map(input.records.map((record) => [record.id, record]));
  // This is the exact validated Core adoption descriptor, not a claim about encrypted wire bytes.
  const descriptor = {
    format: "native-core-adoption/v1",
    stateId: input.manifest,
    epoch: input.epoch,
    sequence: input.upToSeq,
    position: input.upToPos,
    pages: { ...input.pages },
    devices: { ...input.devices },
    buckets: [...input.buckets],
    refound: input.refound ?? false,
  };
  return {
    stateId: input.manifest,
    epoch: input.epoch,
    manifest: descriptor,
    manifestBytesHash: nativeHash(JSON.stringify(descriptor)),
    records(ids: readonly string[]) {
      return new Map(
        ids.map((id) => {
          if (!input.buckets.includes(bucketOf(id, BUCKETS))) return [id, canonicalOf(store.get(id))];
          const record = rows.get(id);
          return [id, record ? validateAdoptionRecord(store, input, record) : undefined];
        }),
      );
    },
  };
};

const transitionSummary = (captured: ReturnType<typeof captureNativePublication>) => ({
  current: captured.current.map(({ carrier }) => ({ carrier })),
  targetById: new Map(
    [...captured.targetById].map(([id, record]) => [id, record ? { deleted: record.deleted } : null] as const),
  ),
});

const transitionLease = (
  owners: NativeResources[],
  transitions: NativeTransition[],
  summary: ReturnType<typeof transitionSummary>,
  target: NativeDestructiveTarget,
  readToken: string,
  signal: AbortSignal,
) => {
  const assertActive = () => {
    signal.throwIfAborted();
    for (const owner of owners) owner.assertActive();
  };
  return {
    captured: summary,
    assertActive,
    current(read: StoreReadView) {
      assertActive();
      return captureNativePublication(read, target).token === readToken;
    },
    install(overlay: NativeOverlay) {
      assertActive();
      for (const transition of transitions) {
        overlay.put(transition);
        const address = nativeFieldAddress(transition.binding);
        for (const lineage of overlay.rows("native-lineage", address)) {
          if (lineage.localAuthorityId !== transition.localAuthorityId) continue;
          overlay.put({
            ...lineage,
            revision: lineage.revision + 1,
            transitions: [...new Set([...lineage.transitions, transition.id])],
          });
        }
      }
    },
    release() {
      for (const owner of owners) owner.release();
    },
  };
};

/** Prepare while canonical/stamp witnesses and authoritative current bodies still exist. */
export const prepareNativeTransition = async (
  store: Store,
  files: NativeEvidenceFiles | undefined,
  input: Adoption,
  signal: AbortSignal,
  override?: { target: NativeDestructiveTarget; purpose: "join-intent" },
) => {
  if (!hasNativeTransitionState(store)) return undefined;
  if (!files) throw new NativeProofUnavailable(new Error("Native transition requires its existing file owner"));
  signal.throwIfAborted();
  const target = override?.target ?? adoptionTarget(store, input);
  const captured = captureNativePublication(store, target);
  const owners: NativeResources[] = [];
  let returned = false;
  try {
    const transitions: NativeTransition[] = [];
    for (const [sourceId, scope] of captured.scopes) {
      const owner = new NativeResources(files, scope.field, scope.localAuthorityId, signal);
      owners.push(owner);
      const witness = await prepareNativeScopeWitness(captured, sourceId, scope, owner);
      transitions.push({
        format: 1,
        type: "native-transition",
        id: nativeHash(JSON.stringify([sourceId, captured.targetDigest, captured.token])),
        revision: 1,
        binding: scope.field,
        localAuthorityId: scope.localAuthorityId,
        previousEpoch: captured.previous.epoch,
        nextEpoch: input.epoch,
        oldAccepted: witness.oldAccepted,
        originalCarrierIds: witness.current.map((item) => item.carrier.id),
        witness: {
          purpose: override?.purpose ?? "adoption",
          snapshot: witness.snapshot,
          conditions: witness.conditions,
          targetStateId: target.stateId,
          targetDigest: captured.targetDigest,
          readToken: captured.token,
        },
      });
    }
    for (const owner of owners) owner.views.clear();
    returned = true;
    return transitionLease(owners, transitions, transitionSummary(captured), target, captured.token, signal);
  } finally {
    if (!returned) for (const owner of owners) owner.release();
  }
};

export type PreparedNativeTransition = NonNullable<Awaited<ReturnType<typeof prepareNativeTransition>>>;
