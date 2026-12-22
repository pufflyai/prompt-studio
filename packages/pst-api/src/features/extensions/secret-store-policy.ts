import type { KeychainProvider } from "./keychain-connection-secret-store";

declare const PSTDIO_BUILD_DESKTOP_RELEASE: boolean | undefined;

// Only release sidecars opt in by default. Launch environment variables such as
// PSTDIO_DESKTOP_SIDECAR are inherited by child processes, including plain Bun.
const releaseSidecar = typeof PSTDIO_BUILD_DESKTOP_RELEASE === "boolean" && PSTDIO_BUILD_DESKTOP_RELEASE;

export const secretFileReason = (input: {
  provider?: KeychainProvider;
  signedRuntime?: boolean;
  env?: NodeJS.ProcessEnv;
}) => {
  const preference = (input.env ?? process.env).PSTDIO_SECRET_STORE;
  if (preference === "file") return "configured_file" as const;
  if (input.signedRuntime === false) return "unsigned_runtime" as const;
  if (input.provider || input.signedRuntime || releaseSidecar || preference === "keychain") return;
  return "unsigned_runtime" as const;
};
