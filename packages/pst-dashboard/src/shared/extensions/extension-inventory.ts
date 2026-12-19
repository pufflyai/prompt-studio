import type { ListProjectExtensionsResponse, ProjectExtensionInstance } from "@pstdio/sdk/api";

type Inventory = ListProjectExtensionsResponse<true>;

const withPublishedStatus = (installed: ProjectExtensionInstance, published?: ProjectExtensionInstance) => {
  if (
    !published ||
    installed.installedExtensionId !== published.installedExtensionId ||
    installed.sourcePath !== published.sourcePath ||
    installed.version !== published.version
  )
    return installed;

  const canUpgrade =
    !installed.sourceRestriction && (installed.canUpgrade || (!installed.linkedFolder && published.canUpgrade));
  const lastError =
    canUpgrade &&
    installed.lastError?.code === "extension_manifest_unsupported_api_version" &&
    published.lastError?.code === installed.lastError.code
      ? published.lastError
      : installed.lastError;
  return {
    ...installed,
    visibility: published.visibility === "public" ? published.visibility : installed.visibility,
    canUpgrade,
    hasPublishedAlternative: !installed.sourceRestriction && installed.enabled && published.hasPublishedAlternative,
    lastError,
  };
};

export const projectMarketplace = (marketplace: Inventory["marketplace"], installed: ProjectExtensionInstance[]) => {
  const names = new Set(installed.map((entry) => entry.installName));
  const ids = new Set(installed.map((entry) => entry.extensionId));
  return marketplace.map((entry) => ({
    ...entry,
    installed: entry.extensionId ? ids.has(entry.extensionId) : names.has(entry.installName),
  }));
};

/** The installed read owns current project state even when discovery finishes later. */
export const mergeExtensionInventory = (installed: Inventory | undefined, complete: Inventory | undefined) => {
  if (!installed || !complete) return installed ?? complete;
  const publication = new Map(complete.extensions.map((entry) => [entry.id, entry]));
  return {
    ...installed,
    extensions: installed.extensions.map((entry) => withPublishedStatus(entry, publication.get(entry.id))),
    marketplace: projectMarketplace(complete.marketplace, installed.extensions),
    marketplaceError: complete.marketplaceError,
  };
};
