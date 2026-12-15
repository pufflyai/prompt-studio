import { EXTENSION_API_VERSION, supportsExtensionApiVersion } from "pstdio-api-contracts/extension-kernel";
import {
  createRegistryClient,
  ExtensionRegistryError,
  embeddedRegistrySeed,
  starterExtensionIds,
} from "pstdio-extensions/distribution";

declare const PSTDIO_BUILD_EXTENSION_BOOTSTRAP:
  | { registry: string; releases: Record<string, { version: string; sha256: string }> }
  | undefined;
export const bundledStarter = (id: string) => {
  if (!starterExtensionIds.includes(id)) return;
  const seed = embeddedRegistrySeed();
  const entry = seed?.releases[id];
  if (
    !seed ||
    !entry ||
    entry.release.id !== id ||
    entry.release.withdrawn ||
    !supportsExtensionApiVersion(entry.release.enginesPstdio, EXTENSION_API_VERSION)
  )
    return;
  return { url: seed.registry, id, release: entry.release, skipRuntimeBundle: !entry.runtime };
};

export const initialRegistryRelease = async (registry: string, id: string, signal?: AbortSignal) => {
  if (typeof PSTDIO_BUILD_EXTENSION_BOOTSTRAP === "undefined" || PSTDIO_BUILD_EXTENSION_BOOTSTRAP.registry !== registry)
    return;
  const pinned = PSTDIO_BUILD_EXTENSION_BOOTSTRAP.releases[id];
  if (!pinned) return;
  const release = (await createRegistryClient(registry).versions(id, signal)).find(
    (release) => release.version === pinned.version,
  );
  // Withdrawal invalidates this initial choice; the ordinary installer selects its replacement.
  if (release?.withdrawn) return;
  if (!release || !supportsExtensionApiVersion(release.enginesPstdio, EXTENSION_API_VERSION))
    throw new ExtensionRegistryError(`No compatible released version ${id}@${pinned.version}.`);
  if (release.sha256 !== pinned.sha256)
    throw new Error("Initial extension release differs from the verified host bootstrap metadata");
  return release;
};
