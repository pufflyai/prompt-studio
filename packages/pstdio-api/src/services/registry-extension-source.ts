import { canonicalExtensionId, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { createRegistryClient, parseRegistrySourceRef } from "pstdio-extensions/distribution";
import type { ExtensionCatalogEntry } from "../features/extensions/extension-catalog";
import type { InstallExtensionSourceInput } from "../features/extensions/install-extension-source";
import type { ExtensionUpgradeServiceDeps } from "./extension-upgrade-service";

import { ExtensionUpgradeUnavailableError } from "./extension-upgrade-unavailable-error";

export interface RegistryUpgradeSource {
  source_kind?: string;
  source_ref: string | null;
  version?: string | null;
}
export const createRegistryExtensionSource = (
  deps: Pick<ExtensionUpgradeServiceDeps, "release" | "prefetchRegistryRelease" | "extensionApiMode">,
  install: NonNullable<ExtensionUpgradeServiceDeps["installExtensionSource"]>,
) => {
  const mode = deps.extensionApiMode ?? legacyExtensionApi;
  const registryFor = (source?: RegistryUpgradeSource) => {
    const recorded = parseRegistrySourceRef(source?.source_ref);
    if (recorded) return { registry: recorded.registry, id: recorded.id, version: recorded.version };
    return null;
  };
  const installRelease = async (id: string, registry: string, options: Omit<InstallExtensionSourceInput, "source">) => {
    return install({
      ...options,
      extensionApiMode: mode,
      source: id,
      installName: options.installName ?? id,
      registrySource: { url: registry, id },
    });
  };
  const hasNewerRelease = async (registry: string, id: string, installedVersion: string) => {
    try {
      const release = await createRegistryClient(registry).latest(id, mode.apiVersion);
      if (Bun.semver.order(release.version, installedVersion) <= 0) return false;
      deps.prefetchRegistryRelease?.({ url: registry, id, release, extensionApiMode: mode });
      return true;
    } catch {
      // Keep the action available so an explicit request can explain a connection or API mismatch.
      return true;
    }
  };
  const upgradeTarget = async (source: RegistryUpgradeSource, catalogEntry?: ExtensionCatalogEntry) => {
    const recorded = registryFor(source);
    const target =
      recorded ??
      (deps.release?.source === "registry" &&
      catalogEntry?.origin.ref === "{hostRelease}" &&
      catalogEntry.extensionId &&
      source.version
        ? { registry: deps.release.ref.slice(4), id: catalogEntry.extensionId, version: source.version }
        : undefined);
    if (!target) return;
    const release = await createRegistryClient(target.registry).latest(target.id, mode.apiVersion);
    if (Bun.semver.order(release.version, source.version ?? target.version) <= 0)
      throw new ExtensionUpgradeUnavailableError("This extension is already up to date.");
    return { url: target.registry, id: target.id, release };
  };
  // Historical records have no selection flag. Require both the host registry and its canonical extension identity.
  const fromHostRegistry = (source: RegistryUpgradeSource & { extension_id?: string }) => {
    const recorded = registryFor(source);
    return Boolean(
      deps.release?.source === "registry" &&
        source.source_kind === "registry" &&
        recorded &&
        source.extension_id &&
        canonicalExtensionId(recorded.id) === canonicalExtensionId(source.extension_id) &&
        recorded.registry === deps.release.ref.slice(4).replace(/\/$/, ""),
    );
  };
  return {
    fromHostRegistry,
    isCustom: (source: RegistryUpgradeSource & { extension_id?: string }) =>
      Boolean(registryFor(source)) && !fromHostRegistry(source),
    upgradeTarget,
    matches: (source: RegistryUpgradeSource) => registryFor(source) !== null,
    canUpgrade: async (source: RegistryUpgradeSource) => {
      const recorded = registryFor(source);
      if (!recorded) return false;
      return hasNewerRelease(recorded.registry, recorded.id, source.version ?? recorded.version);
    },
    canUpgradeCatalog: async (entry: ExtensionCatalogEntry, installedVersion: string) => {
      if (deps.release?.source !== "registry" || entry.origin.ref !== "{hostRelease}" || !entry.extensionId)
        return false;
      return hasNewerRelease(deps.release.ref.slice(4), entry.extensionId, installedVersion);
    },
    installCatalog: (entry: ExtensionCatalogEntry, options: Omit<InstallExtensionSourceInput, "source">) => {
      if (deps.release?.source !== "registry" || entry.origin.ref !== "{hostRelease}" || !entry.extensionId)
        throw new Error("No registry catalog source");
      return installRelease(entry.extensionId, deps.release.ref.slice(4), options);
    },
  };
};
