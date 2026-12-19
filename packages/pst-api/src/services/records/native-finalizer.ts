import type { Change, NativeHostFinalize, NativeMutationRequest } from "pstdio-records";
import type { SpaceHandle } from "./service";

/** Preparation stays outside the manager's existing commit lane; its synchronous journal stays inside. */
export const createRecordNativeFinalizer = (input: {
  handle: Pick<SpaceHandle, "store" | "local">;
  serial<T>(request: NativeMutationRequest, run: () => Promise<T>): Promise<T>;
  assertCurrent(request: NativeMutationRequest): void;
  validateChanges(request: NativeMutationRequest, changes: readonly Change[]): void;
}) => {
  const finalize: NativeHostFinalize = (request, mutate) => {
    const owned = { ...request, binding: structuredClone(request.binding), recordIds: [...request.recordIds] };
    const check = () => {
      owned.admission.signal.throwIfAborted();
      owned.admission.assertCurrent();
      input.assertCurrent(owned);
    };
    check();
    return input.serial(owned, async () => {
      check();
      const ids = new Set(owned.recordIds);
      const before = new Map([...ids].map((id) => [id, input.handle.store.get(id)]));
      const result = mutate({
        assertCurrent: check,
        validateChanges(changes) {
          check();
          for (const change of changes)
            if (!ids.has(change.id)) throw new Error("Native candidate changed its record set");
          input.validateChanges(owned, changes);
        },
      });
      // A post-write source change can withhold the reply, but cannot erase this committed observation.
      input.handle.local.record([...result.visibleChanges], before, (id) => input.handle.store.get(id));
      return result;
    });
  };
  return finalize;
};
