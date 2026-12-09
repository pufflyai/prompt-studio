import type { ExtensionCatalogEntry } from "./extension-catalog";

/** Catalog icons are public display metadata, never host filesystem paths. */
export const resolveCatalogIcon = async (entry: ExtensionCatalogEntry) =>
  entry.icon?.startsWith("./") ? undefined : entry.icon;
