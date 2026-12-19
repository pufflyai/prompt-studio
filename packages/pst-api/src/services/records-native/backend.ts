import type { NativeOperations } from "pstdio-records";
import { openConnectionSecretMetadata } from "../../features/extensions/connection-secret-metadata";
import {
  createKeychainConnectionSecretStore,
  type KeychainProvider,
  probeKeychain,
} from "../../features/extensions/keychain-connection-secret-store";
import { createNativeIssuerFallback } from "./fallback";
import { openNativeIssuerInventory } from "./inventory";
import type { NativeFallbackReason } from "./types";

export interface NativeIssuerBackendInput {
  storageRoot: string;
  provider?: KeychainProvider;
  signedRuntime?: boolean;
  env?: NodeJS.ProcessEnv;
  onFallback?: (reason: NativeFallbackReason) => void;
}

export const openNativeIssuerBackend = async (
  input: NativeIssuerBackendInput,
  operation: ReturnType<NativeOperations["begin"]>,
) => {
  const metadata = await openConnectionSecretMetadata(input.storageRoot, "native-issuer");
  operation.assertActive();
  const inventory = await openNativeIssuerInventory(input.storageRoot);
  operation.assertActive();
  const provider = input.provider ?? Bun.secrets;
  const keychain = createKeychainConnectionSecretStore({ provider, metadata, purpose: "native-issuer" });
  const file = createNativeIssuerFallback(input.storageRoot);
  const env = input.env ?? process.env;
  const unsigned =
    input.signedRuntime === false ||
    (!input.provider && input.signedRuntime !== true && env.PSTDIO_SECRET_STORE !== "keychain");
  let reason: NativeFallbackReason | undefined;
  if (env.PSTDIO_SECRET_STORE === "file") reason = "configured_file";
  else if (unsigned) reason = "unsigned_runtime";
  else if (!(await probeKeychain(provider, metadata.state.homeId, "native-issuer"))) reason = "keychain_unavailable";
  operation.assertActive();
  if (reason) input.onFallback?.(reason);
  return {
    homeId: metadata.state.homeId,
    metadata,
    inventory,
    keychain,
    file,
    mode: reason ? ("file" as const) : ("keychain" as const),
    reason,
    backend: (mode: "keychain" | "file") => (mode === "keychain" ? keychain : file),
  };
};

export type NativeIssuerBackend = Awaited<ReturnType<typeof openNativeIssuerBackend>>;
