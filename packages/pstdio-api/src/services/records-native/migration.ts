import type { NativeOperations } from "pstdio-records";
import type { NativeIssuerBackend } from "./backend";
import { readNativeIssuerKey } from "./signer";
import { type NativeIssuerAllocation, NativeIssuerUnavailable } from "./types";

/** Preserve the exact existing key/ref; old fallback bytes leave only after protected readback and inventory sync. */
export const migrateNativeIssuer = async (
  backend: NativeIssuerBackend,
  allocation: NativeIssuerAllocation,
  encoded: string,
  operation: ReturnType<NativeOperations["begin"]>,
) => {
  if (backend.mode !== "keychain" || allocation.mode !== "file") return;
  await backend.keychain.set(encoded, allocation.ref.secretRef);
  operation.assertActive();
  const roundtrip = await backend.keychain.get(allocation.ref.secretRef);
  const verified = readNativeIssuerKey(allocation.ref, roundtrip);
  verified.fill(0);
  if (roundtrip !== encoded) throw new NativeIssuerUnavailable("damaged");
  operation.assertActive();
  allocation.mode = "keychain";
  try {
    await backend.inventory.save(operation.signal);
  } catch (error) {
    allocation.mode = "file";
    throw error;
  }
  operation.assertActive();
  await backend.file.delete(allocation.ref.secretRef);
};
