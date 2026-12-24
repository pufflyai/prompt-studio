import { resolve } from "node:path";
import { canonicalExtensionId, type ExtensionApiMode } from "pst-api-contracts/extension-host";
import { parseRegistrySourceRef } from "pst-extensions/distribution";
import { resolvePstHome } from "pst-paths";
import { bundledStarter } from "./extension-bootstrap";
import { runExtensionPreparation } from "./extension-preparation";
import { assertExtensionUpgradeWorkingTree, readBaseline } from "./extension-upgrade-baseline";
import type { InstallExtensionSourceInput } from "./install-extension-source-types";

/** Provenance is identical for every namespace; an asserted manifest publisher grants nothing. */
export const verifiedInstallOrigin = (
  source: { kind: "named" | "local"; ref?: string },
  extensionId: string,
  targetPath: string,
  installPath: string,
  review: InstallExtensionSourceInput["reviewedUpgrade"],
) => {
  const registry = parseRegistrySourceRef(source.ref);
  if (source.kind !== "named" || !registry || canonicalExtensionId(registry.id) !== canonicalExtensionId(extensionId))
    return;
  // Only an exact match kept the PSX ref during review. Recheck both trees after preparation.
  if (review) {
    assertExtensionUpgradeWorkingTree(review.originalReleasePath, review.stagedFingerprint);
    assertExtensionUpgradeWorkingTree(installPath, review.stagedFingerprint);
  }
  return { sourcePath: resolve(targetPath), ref: source.ref! };
};

export const matchesInstalledRelease = async (
  source: { source_kind: string; source_path: string; source_ref: string | null },
  extensionId: string,
  registry?: string,
  seedMode?: ExtensionApiMode,
) => {
  const ref = source.source_ref;
  if (!ref || source.source_kind !== "registry") return false;
  const recorded = parseRegistrySourceRef(ref);
  if (!recorded || canonicalExtensionId(recorded.id) !== extensionId) return false;
  if (recorded.registry !== registry) {
    const seed = seedMode && bundledStarter(extensionId, seedMode);
    if (!seed || recorded.registry !== seed.url || recorded.version !== seed.release.version) return false;
  }
  const baseline = readBaseline(resolvePstHome(), ref);
  return (
    !!baseline &&
    baseline ===
      (await runExtensionPreparation<string>("install.fingerprint", { path: source.source_path }).catch(
        () => undefined,
      ))
  );
};
