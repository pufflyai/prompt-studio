import { type ExtensionApiMode, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { supportsExtensionApiVersion } from "pstdio-api-contracts/extension-kernel";
import { createRegistryClient, ExtensionRegistryError, embeddedRegistryRelease } from "pstdio-extensions/distribution";

declare const PSTDIO_BUILD_EXTENSION_BOOTSTRAP:
  | { registry: string; releases: Record<string, { version: string; sha256: string }> }
  | undefined;
export const initialRegistryRelease = async (
  registry: string,
  id: string,
  signal?: AbortSignal,
  mode: ExtensionApiMode = legacyExtensionApi,
) => {
  const bundled = embeddedRegistryRelease(registry, id);
  if (
    bundled &&
    !bundled.release.withdrawn &&
    supportsExtensionApiVersion(bundled.release.enginesPstdio, mode.apiVersion)
  )
    return bundled.release;
  if (typeof PSTDIO_BUILD_EXTENSION_BOOTSTRAP === "undefined" || PSTDIO_BUILD_EXTENSION_BOOTSTRAP.registry !== registry)
    return;
  const pinned = PSTDIO_BUILD_EXTENSION_BOOTSTRAP.releases[id];
  if (!pinned) return;
  const release = (await createRegistryClient(registry).versions(id, signal)).find(
    (release) => release.version === pinned.version,
  );
  // Withdrawal invalidates this initial choice; the ordinary installer selects its replacement.
  if (release?.withdrawn) return;
  if (!release) throw new ExtensionRegistryError(`No compatible released version ${id}@${pinned.version}.`);
  if (!supportsExtensionApiVersion(release.enginesPstdio, mode.apiVersion)) return;
  if (release.sha256 !== pinned.sha256)
    throw new Error("Initial extension release differs from the verified host bootstrap metadata");
  return release;
};
