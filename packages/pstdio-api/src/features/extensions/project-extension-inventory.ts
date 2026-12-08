import { existsSync } from "node:fs";
import { extensionUpgradeConcurrency } from "pstdio-extensions/preparation-client";
import { resolveCatalogIcon } from "./catalog-icon";
import type { ExtensionsRouteDeps } from "./deps";
import { getExtensionCatalog } from "./extension-catalog";
import { runExtensionPreparation } from "./extension-preparation";
import { publicExtensionVisibility, toProjectExtensionInstance } from "./project-extension-instance";
import { readProjectExtensionRestrictions } from "./project-extension-restrictions";
import { listPendingUpgradeActivations } from "./upgrade-activation";

export const listProjectExtensionInventory = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  signal?: AbortSignal,
) => {
  signal?.throwIfAborted();
  // Every availability decision and marketplace row belongs to the same verified catalog read.
  const catalog = await (deps.extensionUpgradeService?.getCatalog?.() ?? getExtensionCatalog());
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
  );
  const pendingActivation = await listPendingUpgradeActivations(deps, projectId);
  const extensions = await Promise.all(
    installedRecords.map(async ({ instance, installedSource }) => {
      const restriction = restrictions.get(installedSource.id);
      return {
        ...toProjectExtensionInstance(instance, installedSource, hashes.get(key(installedSource)), {
          canUpgrade:
            !restriction?.sourceRestriction &&
            (pendingActivation({ instance, installedSource }) ||
              (await deps.extensionUpgradeService?.canUpgrade(installedSource, catalog))),
          hasPublishedAlternative:
            !restriction?.sourceRestriction &&
            instance.enabled &&
            (await deps.extensionUpgradeService?.hasPublishedAlternative?.(installedSource, catalog)),
        }),
        ...restriction,
      };
    }),
  );
  const installedNames = new Set(installedRecords.map(({ installedSource }) => installedSource.install_name));
  const installedIds = new Set(installedRecords.map(({ installedSource }) => installedSource.extension_id));
  const releaseRef = deps.extensionUpgradeService?.registry ? undefined : deps.extensionUpgradeService?.releaseRef;
  const marketplace = await Promise.all(
    catalog.extensions
      .filter((extension) => extension.listed !== false)
      .map(async (extension) => ({
        installName: extension.installName,
        extensionId: extension.extensionId,
        icon: await resolveCatalogIcon(extension),
        displayName: extension.displayName,
        description: extension.description,
        origin: {
          kind: extension.origin.kind,
          path: extension.origin.path,
          // Catalog entries that follow the host release show the release they install.
          ref: extension.origin.ref === "{hostRelease}" ? (releaseRef ?? extension.origin.ref) : extension.origin.ref,
          url: extension.origin.url,
        },
        publisher: extension.extensionId?.split(".")[0] ?? extension.publisher,
        author:
          extension.extensionId || extension.publisher
            ? { kind: "publisher" as const, publisher: extension.extensionId?.split(".")[0] ?? extension.publisher! }
            : undefined,
        visibility: publicExtensionVisibility(extension.extensionId),
        registry:
          deps.extensionUpgradeService?.registry && extension.extensionId && extension.origin.ref === "{hostRelease}"
            ? { url: deps.extensionUpgradeService.registry, extensionId: extension.extensionId }
            : undefined,
        installed:
          installedNames.has(extension.installName) ||
          Boolean(extension.extensionId && installedIds.has(extension.extensionId)),
      })),
  );
  return { extensions, marketplace, upgradeConcurrency: extensionUpgradeConcurrency };
};
