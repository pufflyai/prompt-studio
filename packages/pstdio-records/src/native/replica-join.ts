import type { CachedOutcomes } from "../engine/admissions";
import { planJoin } from "../engine/adoption";
import type { Store } from "../store/store";
import { BUCKETS, type PendingEntry } from "../store/types";
import { nativeHash } from "./binding";
import type { NativeEvidenceFiles } from "./evidence-files";
import { NativeOverlay } from "./metadata";
import { planRetainNativePending } from "./retention";
import { hasNativeTransitionState, prepareNativeTransition } from "./transition-preparation";

export interface NativeJoinTarget {
  epoch: number;
  manifest: string | null;
  headSequence: number;
}
class NativeJoinReadChanged extends Error {}

const joinNativeReplica = async (
  store: Store,
  device: string,
  files: NativeEvidenceFiles | undefined,
  observed: NativeJoinTarget,
  signal: AbortSignal,
  install: () => void,
  cached?: CachedOutcomes,
) => {
  const descriptor = {
    format: "native-join-intent/v1",
    observedStream: { ...observed },
    localReset: { epoch: 0, sequence: 0, position: 0 },
  };
  const target = {
    stateId: observed.manifest,
    epoch: observed.epoch,
    manifest: descriptor,
    manifestBytesHash: nativeHash(JSON.stringify(descriptor)),
    // This is the actual intermediate LOCAL clear, not negative knowledge about the remote source.
    records: (ids: readonly string[]) => new Map(ids.map((id) => [id, undefined])),
  };
  for (;;) {
    signal.throwIfAborted();
    const prepared = await prepareNativeTransition(
      store,
      files,
      {
        buckets: Array.from({ length: BUCKETS }, (_, bucket) => bucket),
        records: [],
        epoch: observed.epoch,
        manifest: observed.manifest ?? "",
        upToSeq: 0,
        upToPos: 0,
        pages: {},
        devices: {},
      },
      signal,
      { target, purpose: "join-intent" },
    );
    try {
      try {
        store.plan("reset", (read) => {
          if (prepared && !prepared.current(read)) throw new NativeJoinReadChanged();
          const overlay = new NativeOverlay(read);
          prepared?.install(overlay);
          const retained = planRetainNativePending(read, { reason: "join", ...observed }, overlay);
          const batch = planJoin(read, device, retained.remaining, cached);
          const stages = overlay.patch();
          return {
            batch: {
              ...batch,
              stagedAdd: stages.stagedAdd,
              stagedRemove: stages.stagedRemove,
              outcomes: retained.batch.outcomes,
            },
            value: undefined,
          };
        });
      } catch (error) {
        if (error instanceof NativeJoinReadChanged) continue;
        throw error;
      }
      install();
      await store.durable();
      prepared?.assertActive();
      signal.throwIfAborted();
      return;
    } finally {
      prepared?.release();
    }
  }
};

export const prepareReplicaJoin = (
  store: Store,
  device: string,
  pending: PendingEntry[],
  files: NativeEvidenceFiles | undefined,
  observed: NativeJoinTarget | undefined,
  signal: AbortSignal | undefined,
  install: () => void,
  cached?: CachedOutcomes,
) => {
  if (!hasNativeTransitionState(store)) {
    store.reset(planJoin(store, device, pending, cached));
    install();
    return;
  }
  if (!observed) throw new Error("Native join requires its observed nonempty target stream");
  return joinNativeReplica(store, device, files, observed, signal ?? new AbortController().signal, install, cached);
};
