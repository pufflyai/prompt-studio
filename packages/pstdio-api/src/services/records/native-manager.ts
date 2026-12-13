import { NativeEngine, type NativeEvidenceFiles, type NativeMutationRequest } from "pstdio-records";
import { ownerKey } from "./identity";
import { createRecordNativeFinalizer } from "./native-finalizer";
import type { SpaceHandle } from "./service";
import type { RecordsOwner } from "./types";

/** Host-private engine acquisition; source access captures the admission before calling the real engine. */
export const createManagerNativeEngines = (input: {
  files: NativeEvidenceFiles;
  open(owner: RecordsOwner): Promise<SpaceHandle>;
  peek(owner: RecordsOwner): SpaceHandle | undefined;
  assertOwner(owner: RecordsOwner): void;
  serial<T>(key: string, run: () => Promise<T>): Promise<T>;
}) => {
  const engines = new WeakMap<SpaceHandle, NativeEngine>();
  return async (owner: RecordsOwner) => {
    const scope = { ...owner, ...(owner.space ? { space: { ...owner.space } } : {}) };
    input.assertOwner(scope);
    const handle = await input.open(scope);
    input.assertOwner(scope);
    if (input.peek(scope) !== handle) throw new Error("Native Records space changed");
    const existing = engines.get(handle);
    if (existing) return existing;
    const assertCurrent = (request: NativeMutationRequest) => {
      const { binding } = request;
      const current = { ...scope, ownerId: binding.ownerId, signal: undefined };
      input.assertOwner(current);
      if (
        binding.projectId !== current.projectId ||
        binding.spaceKey !== ownerKey(current) ||
        !binding.itemId.startsWith(`${binding.ownerId}:`) ||
        !binding.kind.startsWith(`${binding.ownerId}/`) ||
        !handle.store.schema[binding.kind]?.text?.includes(binding.path) ||
        input.peek(current) !== handle
      )
        throw new Error("Native field does not belong to its admitted Records space");
    };
    const engine = new NativeEngine({
      replica: handle.replica,
      files: input.files,
      finalize: createRecordNativeFinalizer({
        handle,
        assertCurrent,
        validateChanges: (_request, changes) => handle.validateReferences([...changes]),
        serial: (request, run) =>
          input.serial(`${scope.projectId}\0${handle.key}\0${request.binding.ownerId}\0commit`, run),
      }),
    });
    const dispose = async () => {
      try {
        await engine.close();
      } finally {
        engines.delete(handle);
        handle.disposers.delete(dispose);
      }
    };
    engines.set(handle, engine);
    handle.disposers.add(dispose);
    return engine;
  };
};
