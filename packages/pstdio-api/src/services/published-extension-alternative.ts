import { existsSync } from "node:fs";
import { join } from "node:path";
import { canonicalExtensionId, type ExtensionApiMode } from "pstdio-api-contracts/extension-host";
import type { ExtensionRelease } from "../app-config";
import type { ExtensionCatalog } from "../features/extensions/extension-catalog";
import type { InstallExtensionSourceInput } from "../features/extensions/install-extension-source";
import { compatibilityError } from "../features/extensions/project-extension-instance";
import { ExtensionUpgradeUnavailableError } from "./extension-upgrade-unavailable-error";

// A local copy can only switch to its published release when the review keeps the
// folder as a separate provider, which it does for a folder that is its own git checkout.
export const keepsLocalCheckout = (path: string) => existsSync(join(path, ".git"));

export const createPublishedExtensionAlternative = (
  catalog: () => Promise<ExtensionCatalog>,
  release: ExtensionRelease | null,
  extensionApiMode: ExtensionApiMode,
) => {
  const lookup = async (id: string, snapshot?: ExtensionCatalog) =>
    (snapshot ?? (await catalog())).extensions.find(
      (entry) =>
        entry.listed !== false &&
        entry.extensionId &&
        canonicalExtensionId(entry.extensionId) === canonicalExtensionId(id),
    );
  const available = async (
    source: { source_kind?: string; extension_id: string; source_path: string },
    snapshot?: ExtensionCatalog,
  ) =>
    source.source_kind === "local_path" &&
    Boolean(release) &&
    keepsLocalCheckout(source.source_path) &&
    (await lookup(source.extension_id, snapshot)) !== undefined;

  const input = async (
    id: string,
    source?: Parameters<typeof compatibilityError>[0],
  ): Promise<InstallExtensionSourceInput> => {
    const entry = await lookup(id);
    if (!release || !entry?.extensionId)
      throw new ExtensionUpgradeUnavailableError("This local copy has no published alternative.");
    if (entry.origin.kind === "registry")
      return { source: entry.origin.path, registrySource: { url: entry.origin.url, id: entry.origin.path } };
    if (release.source === "registry" && entry.origin.ref === "{hostRelease}") {
      return {
        source: entry.installName,
        registrySource: { url: release.ref.slice(4), id: entry.extensionId },
      };
    }
    if (
      release.source === "workspace" &&
      entry.origin.ref === "{hostRelease}" &&
      source &&
      compatibilityError(source, { extensionApiMode })
    ) {
      return {
        source: join(release.root, entry.origin.path),
        skipInstall: true,
        reuseInstalledDependencies: true,
      };
    }
    return {
      source: entry.installName,
      hostReleaseRef: release.ref,
      originSource: { kind: "release", origin: entry.origin },
      ref: entry.origin.ref === "{hostRelease}" ? release.ref : entry.origin.ref,
    };
  };
  return { available, input };
};
