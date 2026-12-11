import { parseRegistrySourceRef } from "pstdio-extensions/distribution";
import { parseExtensionSourceRef } from "../../services/extension-source-ref";
import { type ExtensionCatalog, packagedExtensionCatalog, selectExtensionCatalogEntry } from "./extension-catalog";

export const trustedCatalogEntry = (
  source: { install_name: string; extension_id: string },
  catalog: ExtensionCatalog,
) => {
  const trusted = selectExtensionCatalogEntry(packagedExtensionCatalog, source.install_name);
  const selected = selectExtensionCatalogEntry(catalog, source.install_name);
  // Registry delivery does not replace the historical Git provenance of an existing source.
  const origin =
    trusted &&
    selected?.origin.kind === "registry" &&
    selected.extensionId === trusted.extensionId &&
    selected.origin.path === trusted.extensionId
      ? trusted.origin
      : selected?.origin;
  if (
    !trusted ||
    !origin ||
    origin.url !== trusted.origin.url ||
    origin.path !== trusted.origin.path ||
    origin.ref !== trusted.origin.ref ||
    source.extension_id !== trusted.extensionId
  )
    return undefined;
  return trusted;
};

export const isManagedCatalogSource = (
  source: { install_name: string; extension_id: string; source_kind: string; source_ref: string | null },
  catalog: ExtensionCatalog,
  registryUrl?: string,
) => {
  const trusted = trustedCatalogEntry(source, catalog);
  if (!trusted) return false;
  const registry = parseRegistrySourceRef(source.source_ref);
  // 0.48 recorded some catalog tools in project folders as local_path with their official Git ref.
  const git = parseExtensionSourceRef(source.source_ref);
  if (
    !(git?.url === trusted.origin.url && git.path === trusted.origin.path) &&
    !(source.source_kind === "registry" && registry?.id === source.extension_id && registry.registry === registryUrl)
  )
    return false;
  return true;
};
