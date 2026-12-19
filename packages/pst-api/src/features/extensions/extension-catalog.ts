import { type ExtensionCatalog, ExtensionRegistryError } from "pstdio-extensions/distribution";
import type { ExtensionRelease } from "../../app-config";

export type { ExtensionCatalog, ExtensionCatalogEntry } from "pstdio-extensions/distribution";

export const requireExtensionRegistry = (release: ExtensionRelease | null) => {
  const selector = [
    "PSTDIO_EXTENSION_CATALOG",
    "PSTDIO_SIGNED_EXTENSION_CATALOG",
    "PSTDIO_EXTENSION_CATALOG_TRUST_FILE",
  ].find((key) => process.env[key]?.trim());
  if (selector || !release?.ref.startsWith("psx:"))
    throw new ExtensionRegistryError(
      `Remove ${selector ?? "the Git PSTDIO_EXTENSION_RELEASE_REF"} and restart. Set PSTDIO_EXTENSION_RELEASE_REF=psx:https://your-registry.example for a private PSX registry, or install from a folder or GitHub URL.`,
    );
  return release.ref.slice(4).replace(/\/$/, "");
};

export const selectExtensionCatalogEntry = (catalog: ExtensionCatalog, id: string) =>
  catalog.extensions.find((entry) => entry.extensionId === id);
