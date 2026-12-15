import { existsSync } from "node:fs";
import { join } from "node:path";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { ExtensionCatalog } from "../features/extensions/extension-catalog";
import type { InstallExtensionSourceInput } from "../features/extensions/install-extension-source";
import { ExtensionUpgradeUnavailableError } from "./extension-upgrade-unavailable-error";

// A local copy can only switch to its published release when the review keeps the
// folder as a separate provider, which it does for a folder that is its own git checkout.
export const keepsLocalCheckout = (path: string) => existsSync(join(path, ".git"));

export const createPublishedExtensionAlternative = (catalog: () => Promise<ExtensionCatalog>) => {
  const lookup = async (id: string, snapshot?: ExtensionCatalog) =>
    (snapshot ?? (await catalog())).extensions.find(
      (entry) => canonicalExtensionId(entry.extensionId) === canonicalExtensionId(id),
    );
  const available = async (
    source: { source_kind?: string; extension_id: string; source_path: string },
    snapshot?: ExtensionCatalog,
  ) =>
    (source.source_kind === "git" || (source.source_kind === "local_path" && keepsLocalCheckout(source.source_path))) &&
    (await lookup(source.extension_id, snapshot)) !== undefined;

  const input = async (id: string): Promise<InstallExtensionSourceInput> => {
    const entry = await lookup(id);
    if (!entry) throw new ExtensionUpgradeUnavailableError("This copy has no published alternative.");
    return { source: entry.extensionId, registrySource: { url: entry.origin.url, id: entry.extensionId } };
  };
  return { available, input };
};
