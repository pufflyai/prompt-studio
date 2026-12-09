import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { createRegistryClient } from "pstdio-extensions/distribution";

declare const PSTDIO_BUILD_EXTENSION_BOOTSTRAP:
  | { registry: string; releases: Record<string, { version: string; sha256: string }> }
  | undefined;
export const initialRegistryRelease = async (registry: string, id: string, signal?: AbortSignal) => {
  if (typeof PSTDIO_BUILD_EXTENSION_BOOTSTRAP === "undefined" || PSTDIO_BUILD_EXTENSION_BOOTSTRAP.registry !== registry)
    return;
  const pinned = PSTDIO_BUILD_EXTENSION_BOOTSTRAP.releases[id];
  if (!pinned) return;
  const release = await createRegistryClient(registry).exact(id, pinned.version, EXTENSION_API_VERSION, signal);
  if (release.sha256 !== pinned.sha256)
    throw new Error("Initial extension release differs from the verified host bootstrap metadata");
  return release;
};
