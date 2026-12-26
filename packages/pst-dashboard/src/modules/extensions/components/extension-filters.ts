import type { MarketplaceExtension, ProjectExtensionInstance } from "@pstdio/sdk/api";
import { isReviewedInstallName } from "pst-api-contracts/extension-host";

export interface ExtensionFilters {
  search: string;
}

export const defaultExtensionFilters: ExtensionFilters = { search: "" };

export const isIndividualExtension = (entry: { extensionPack?: readonly string[] }) => !entry.extensionPack;

export const catalogExtensionId = (extension: MarketplaceExtension<true>) =>
  extension.extensionId ?? extension.registry?.extensionId ?? extension.installName;

export const matchesExtensionSearch = (
  extension: { displayName: string; extensionId?: string; installName?: string; description?: string },
  search: string,
) => {
  const query = search.trim().toLowerCase();
  return [
    extension.displayName,
    extension.extensionId ?? "",
    extension.installName ?? "",
    extension.description ?? "",
  ].some((value) => value.toLowerCase().includes(query));
};

// Older installations may have identical change times after a provider switch.
const moreRecent = (candidate: ProjectExtensionInstance, current: ProjectExtensionInstance) =>
  candidate.instanceUpdatedAt === current.instanceUpdatedAt
    ? (candidate.instanceCreatedAt ?? "") > (current.instanceCreatedAt ?? "")
    : (candidate.instanceUpdatedAt ?? "") > (current.instanceUpdatedAt ?? "");

export const listedExtensions = (installed: ProjectExtensionInstance[]) => {
  const copies = new Map<string, ProjectExtensionInstance>();
  const separate = [];
  for (const extension of installed) {
    if (!isIndividualExtension(extension)) continue;
    const registryInstall =
      extension.visibility === "public" &&
      (extension.installName === extension.name || extension.installName === extension.extensionId);
    if (
      extension.scope !== "global" ||
      extension.ownership === "mine" ||
      (!extension.enabled && extension.updateAvailable) ||
      (!registryInstall && !isReviewedInstallName(extension.installName))
    ) {
      separate.push(extension);
      continue;
    }
    const current = copies.get(extension.extensionId);
    if (!current || extension.enabled || (!current.enabled && moreRecent(extension, current))) {
      copies.set(extension.extensionId, extension);
    }
  }
  return [...separate, ...copies.values()];
};
