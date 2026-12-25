import { extensionUpgradeConcurrency } from "pst-extensions/preparation-client";
import { resolveCatalogIcon } from "./catalog-icon";
import type { ExtensionsRouteDeps } from "./deps";
import type { ExtensionCatalog } from "./extension-catalog";
import { readExtensionSourceHashes } from "./extension-source-hashes";
import { linkedFolderChanged, parseLinkedFolderRef } from "./linked-folder-source";
import { hasInstalledSource, toProjectExtensionInstance } from "./project-extension-instance";
import { readProjectExtensionRestrictions } from "./project-extension-restrictions";
import { listPendingUpgradeActivations } from "./upgrade-activation";

const extensionFolderDenied = (path: string) => ({
  code: "extension_folder_denied",
  message: `Prompt Studio is not allowed to read ${path}. Allow access to this folder in your system settings, then restart Prompt Studio.`,
});

export const listProjectExtensionInventory = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  signal?: AbortSignal,
  registryOrigins = false,
  installedOnly = false,
) => {
  signal?.throwIfAborted();
  // Every availability decision and marketplace row belongs to the same verified catalog read.
  let catalog: ExtensionCatalog | undefined;
  let marketplaceError: string | undefined;
  if (!installedOnly && registryOrigins) {
    try {
      catalog = await deps.extensionUpgradeService?.getCatalog?.();
    } catch (error) {
      marketplaceError = error instanceof Error ? error.message : "PSX is unavailable. Try again.";
    }
  }
  const key = (source: { id: string; source_path: string }) => `${source.id}\0${source.source_path}`;
  const hashes = new Map<string, string | null>();
  let records = await deps.extensionService.listProjectExtensionInstances(projectId);
  let installedRecords = records.filter(hasInstalledSource);
  while (true) {
    const missing = installedRecords
      .map(({ installedSource }) => installedSource)
      .filter((source) => !hashes.has(key(source)));
    if (!missing.length) break;
    const current = await readExtensionSourceHashes(
      missing.map((source) => source.source_path),
      signal,
    );
    for (const source of missing) hashes.set(key(source), current.hashes.get(source.source_path) ?? null);
    // A build or source replacement can finish while inspection waits. Read its
    // current feedback, and inspect any new source before describing its edits.
    records = await deps.extensionService.listProjectExtensionInstances(projectId);
    installedRecords = records.filter(hasInstalledSource);
  }
  const restrictions = await readProjectExtensionRestrictions(
    deps,
    projectId,
    installedRecords.map(({ installedSource }) => installedSource),
    installedOnly,
  );
  const pendingActivation = await listPendingUpgradeActivations(deps, projectId);
  const extensions = await Promise.all(
    installedRecords.map(async ({ instance, installedSource }) => {
      const restriction = restrictions.get(installedSource.id);
      const linked = parseLinkedFolderRef(installedSource.source_ref);
      const hash = hashes.get(key(installedSource));
      return {
        ...toProjectExtensionInstance(instance, installedSource, hash, {
          extensionApiMode: deps.extensionApiMode,
          canUpgrade:
            !restriction?.sourceRestriction &&
            (pendingActivation({ instance, installedSource }) ||
              (!installedOnly && !marketplaceError
                ? await deps.extensionUpgradeService?.canUpgrade(installedSource)
                : Boolean(linked && (await linkedFolderChanged(linked))))),
          hasPublishedAlternative:
            !restriction?.sourceRestriction &&
            instance.enabled &&
            !!catalog &&
            (await deps.extensionUpgradeService?.hasPublishedAlternative?.(installedSource, catalog)),
        }),
        // A null hash means the operating system refused the folder. Report it on its own row.
        ...(hash === null && {
          status: "error" as const,
          lastError: extensionFolderDenied(installedSource.source_path),
        }),
        ...restriction,
      };
    }),
  );
  const installedIds = new Set(installedRecords.map(({ installedSource }) => installedSource.extension_id));
  const marketplace = await Promise.all(
    (catalog?.extensions ?? []).map(async (entry) => ({
      ...entry,
      icon: await resolveCatalogIcon(entry),
      author: { kind: "publisher" as const, publisher: entry.extensionId.split(".")[0]! },
      visibility: "public" as const,
      registry: { url: entry.origin.url, extensionId: entry.extensionId },
      installed: installedIds.has(entry.extensionId),
    })),
  );
  return {
    extensions,
    marketplace,
    ...(marketplaceError && { marketplaceError }),
    upgradeConcurrency: extensionUpgradeConcurrency,
  };
};
