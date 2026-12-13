import type { Change } from "../core/types";
import type { Store } from "../store/store";
import type { NativeFieldBinding } from "./binding";

/** Host-captured project/source/grant/claim authority; checking it cannot yield. */
export interface NativeSourceAdmission {
  readonly signal: AbortSignal;
  assertCurrent(): void;
}

export interface NativeMutationGuard {
  assertCurrent(): void;
  /** Receives the actual recomputed complete changes inside the owning Store plan. */
  validateChanges(changes: readonly Change[]): void;
}

export interface NativeMutationRequest {
  readonly operation: "open" | "resume" | "register-child" | "snapshot" | "submit";
  readonly binding: Readonly<NativeFieldBinding>;
  readonly admission: NativeSourceAdmission;
  readonly recordIds: readonly string[];
}

export interface NativeMutation<T> {
  readonly value: T;
  readonly visibleChanges: readonly Change[];
}

/** The actual manager supplies its existing exact-owner commit serial and observation journal. */
export type NativeHostFinalize = <T>(
  request: NativeMutationRequest,
  mutate: (guard: NativeMutationGuard) => NativeMutation<T>,
) => Promise<NativeMutation<T>>;

const thenable = (value: unknown) =>
  value !== null && (typeof value === "object" || typeof value === "function") && "then" in value;

const synchronous = (value: unknown) => {
  if (thenable(value)) throw new Error("Native authority checks must be synchronous");
};

export const assertNativeAdmission = (admission: NativeSourceAdmission) => {
  admission.signal.throwIfAborted();
  synchronous(admission.assertCurrent());
};

/** Do not permit a production caller to substitute an asynchronous or skipped mutation. */
export const finalizeNative = async <T>(
  store: Pick<Store, "durable">,
  finalize: NativeHostFinalize,
  request: NativeMutationRequest,
  mutate: (guard: NativeMutationGuard) => NativeMutation<T>,
) => {
  let entered = false;
  try {
    const result = await finalize(request, (guard) => {
      if (entered) throw new Error("Native finalization must run its mutation exactly once");
      entered = true;
      assertNativeAdmission(request.admission);
      const current: NativeMutationGuard = {
        assertCurrent() {
          assertNativeAdmission(request.admission);
          synchronous(guard.assertCurrent());
        },
        validateChanges(changes) {
          synchronous(guard.validateChanges(changes));
        },
      };
      current.assertCurrent();
      const result = mutate(current);
      if (thenable(result) || thenable(result?.value)) throw new Error("Native mutation must be synchronous");
      return result;
    });
    if (!entered) throw new Error("Native finalization did not enter its mutation");
    return result;
  } catch (error) {
    if (entered) {
      try {
        await store.durable();
      } catch (durability) {
        if (durability !== error)
          throw new AggregateError([error, durability], "Native finalization and durability failed");
      }
    }
    throw error;
  }
};
