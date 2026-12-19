import { canonicalExtensionId, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { createRegistryClient, parseRegistrySourceRef } from "pstdio-extensions/distribution";
import { bundledStarter } from "../features/extensions/extension-bootstrap";
import { requireExtensionRegistry } from "../features/extensions/extension-catalog";
import { isRetiredExtension } from "../features/extensions/retired-extensions";
import type { ExtensionUpgradeServiceDeps } from "./extension-upgrade-service";

import { ExtensionUpgradeUnavailableError } from "./extension-upgrade-unavailable-error";

export interface RegistryUpgradeSource {
  source_kind?: string;
  extension_id?: string;
  source_ref: string | null;
  version?: string | null;
}
export const createRegistryExtensionSource = (
  deps: Pick<ExtensionUpgradeServiceDeps, "release" | "prefetchRegistryRelease" | "extensionApiMode">,
) => {
  const extensionApiMode = deps.extensionApiMode ?? legacyExtensionApi;
  const registryFor = (source: RegistryUpgradeSource) => {
    if (source.source_kind !== "registry" || !source.extension_id || isRetiredExtension(source.extension_id)) return;
    const recorded = parseRegistrySourceRef(source.source_ref);
    if (!recorded || canonicalExtensionId(recorded.id) !== canonicalExtensionId(source.extension_id)) return;
    if (source.version && source.version !== recorded.version) return;
    return recorded;
  };
  const upgradeTarget = async (source: RegistryUpgradeSource) => {
    const target = registryFor(source);
    if (!target) return;
    // A public build can supply the initial files to a private host. Never
    // contact the build registry or switch the recorded publisher implicitly.
    const configured = requireExtensionRegistry(deps.release);
    if (target.registry !== configured && bundledStarter(target.id, extensionApiMode)?.url === target.registry) return;
    const release = await createRegistryClient(target.registry).latest(target.id, extensionApiMode.apiVersion);
    if (Bun.semver.order(release.version, target.version) <= 0)
      throw new ExtensionUpgradeUnavailableError("This extension is already up to date.");
    return { url: target.registry, id: target.id, release };
  };
  return {
    upgradeTarget,
    canUpgrade: async (source: RegistryUpgradeSource) => {
      try {
        const target = await upgradeTarget(source);
        if (!target) return false;
        deps.prefetchRegistryRelease?.({ ...target, extensionApiMode });
        return true;
      } catch {
        return false;
      }
    },
  };
};
