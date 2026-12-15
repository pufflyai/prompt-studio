import { existsSync } from "node:fs";
import { extensionUpgradeConcurrency } from "pstdio-extensions/preparation-client";
import { resolveCatalogIcon } from "./catalog-icon";
import type { ExtensionsRouteDeps } from "./deps";
import type { ExtensionCatalog } from "./extension-catalog";
import { runExtensionPreparation } from "./extension-preparation";
import { linkedFolderChanged, parseLinkedFolderRef } from "./linked-folder-source";
import { toProjectExtensionInstance } from "./project-extension-instance";
import { readProjectExtensionRestrictions } from "./project-extension-restrictions";
import { listPendingUpgradeActivations } from "./upgrade-activation";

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
  let installedRecords = records.filter(({ installedSource }) => existsSync(installedSource.source_path));
  while (true) {
    const missing = installedRecords.filter(({ installedSource }) => !hashes.has(key(installedSource)));
    if (!missing.length) break;
    // Inventory checks discover edits; polling status must not repeatedly retire a
    // live frontend validation as though every source were a requested tool.
    // Each request owns at most one queued inspection, including while live work
    // holds admission. Abandoning its read releases that waiter's queue ownership.
    for (const { installedSource } of missing) {
      hashes.set(
        key(installedSource),
        await runExtensionPreparation<string>(
          "source.hash",
          { sourcePath: installedSource.source_path },
          { preserveActiveContinuation: true, signal },
        ),
      );
    }
    // A build or source replacement can finish while inspection waits. Read its
    // current feedback, and inspect any new source before describing its edits.
    records = await deps.extensionService.listProjectExtensionInstances(projectId);
    // Uninstall retains data-bearing rows for same-path restore.
    installedRecords = records.filter(({ installedSource }) => existsSync(installedSource.source_path));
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
      return {
        ...toProjectExtensionInstance(instance, installedSource, hashes.get(key(installedSource)), {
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
