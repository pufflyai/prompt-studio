import { readModelClock } from "../read-models/storage-state";
import type { Store, StoreReadView } from "../store/store";
import {
  assertNativeAdmission,
  finalizeNative,
  type NativeHostFinalize,
  type NativeMutationRequest,
} from "./host-turn";
import { nativeReadToken } from "./snapshot";

export interface NativeDelivery<T> {
  value: T;
  witness: string;
}

export const nativeOperationWitness = (store: Store, request: Pick<NativeMutationRequest, "binding">) =>
  JSON.stringify([readModelClock(store.idx.db), nativeReadToken(store, request.binding, store.pending())]);

/** Unavailability is also a current decision; no missing-proof path bypasses admission or close. */
export const unavailableNative = async <T>(
  store: Store,
  finalize: NativeHostFinalize,
  request: NativeMutationRequest,
  signal: AbortSignal,
  decide: (read: StoreReadView) => T,
) => {
  for (;;) {
    signal.throwIfAborted();
    const turn = await finalizeNative(store, finalize, request, (guard) => {
      const value = store.plan("commit", (read) => {
        guard.assertCurrent();
        signal.throwIfAborted();
        return { batch: {}, value: decide(read) };
      });
      return { value: { result: value, witness: nativeOperationWitness(store, request) }, visibleChanges: [] };
    });
    await store.durable();
    const result = structuredClone(turn.value.result);
    signal.throwIfAborted();
    assertNativeAdmission(request.admission);
    if (nativeOperationWitness(store, request) !== turn.value.witness) continue;
    return { value: result, witness: turn.value.witness };
  }
};
