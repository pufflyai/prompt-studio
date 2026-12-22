import type { Store } from "../store/store";
import type { NativeEvidenceFiles } from "./evidence-files";
import { assertNativeAdmission, finalizeNative, type NativeHostFinalize } from "./host-turn";
import { assertNativeSigner } from "./open";
import type { NativeChildRegistration, NativeRegistrationResult } from "./operation-types";
import { planNativeChild } from "./registration-plan";
import { captureNativeChild, prepareNativeChild } from "./registration-proof";
import { NativeProofUnavailable, NativeResources } from "./resources";
import { nativeTerminalRecord } from "./terminal";
import { type NativeDelivery, nativeOperationWitness, unavailableNative } from "./unavailable";

/** Registers only a frozen pre-edit graph; it never consults today's visible graph as a basis. */
export const registerNativeChild = async (
  store: Store,
  device: string,
  files: NativeEvidenceFiles,
  finalize: NativeHostFinalize,
  input: NativeChildRegistration,
  signal: AbortSignal,
): Promise<NativeDelivery<NativeRegistrationResult>> => {
  const { signer, admission } = input;
  const binding = signer.verify(input.basis).binding;
  const unavailable = (kind: "held" | "unknown" | "retired", reason: string) =>
    unavailableNative(
      store,
      finalize,
      { operation: "register-child", binding, admission, recordIds: [] },
      signal,
      (read) => {
        assertNativeSigner(binding, device, signer);
        return nativeTerminalRecord(read, binding)
          ? { kind: "retired" as const, reason: "source-terminal" }
          : { kind, reason };
      },
    );
  for (;;) {
    signal.throwIfAborted();
    assertNativeAdmission(admission);
    if (nativeTerminalRecord(store, binding)) return unavailable("retired", "source-terminal");
    const capture = captureNativeChild(store, device, input);
    if (!capture) return unavailable("unknown", "original-view-unavailable");
    const resources = new NativeResources(files, binding, capture.source.localAuthorityId, signal);
    try {
      const prepared = await prepareNativeChild(store, device, input, capture, resources);
      if (prepared.kind !== "prepared") return await unavailable(prepared.kind, prepared.reason);
      const turn = await finalizeNative(
        store,
        finalize,
        { operation: "register-child", binding, admission, recordIds: [] },
        (guard) => {
          const value = store.plan<NativeRegistrationResult | undefined>("commit", (read) =>
            planNativeChild(read, device, input, prepared, resources, guard),
          );
          return { value: { result: value, token: nativeOperationWitness(store, { binding }) }, visibleChanges: [] };
        },
      );
      if (!turn.value.result) continue;
      await store.durable();
      const result = structuredClone(turn.value.result);
      resources.assertActive();
      assertNativeAdmission(admission);
      signer.assertActive();
      if (nativeOperationWitness(store, { binding }) !== turn.value.token) continue;
      return { value: result, witness: turn.value.token };
    } catch (error) {
      if (!(error instanceof NativeProofUnavailable)) throw error;
      return await unavailable("unknown", "original-child-proof-unavailable");
    } finally {
      resources.release();
    }
  }
};
