import { existsSync } from "node:fs";
import { extensionUpgradeConcurrency } from "pstdio-extensions/preparation-client";
import { resolveCatalogIcon } from "./catalog-icon";
import type { ExtensionsRouteDeps } from "./deps";
import { type ExtensionCatalogEntry, getExtensionCatalog } from "./extension-catalog";
import { runExtensionPreparation } from "./extension-preparation";
import { linkedFolderChanged, parseLinkedFolderRef } from "./linked-folder-source";
import { publicExtensionVisibility, toProjectExtensionInstance } from "./project-extension-instance";
import { readProjectExtensionRestrictions } from "./project-extension-restrictions";
import { currentPackMembers } from "./retired-extensions";
import { listPendingUpgradeActivations } from "./upgrade-activation";

const catalogPackId = ({ extensionId, installName, publisher }: ExtensionCatalogEntry) => {
  if (extensionId) return extensionId;
  return publisher && !installName.includes(".") ? `${publisher}.${installName}` : installName;
};

const catalogRegistry = (entry: ExtensionCatalogEntry, registry?: string) => {
  if (entry.origin.kind === "registry") return { url: entry.origin.url, extensionId: entry.origin.path };
  if (registry && entry.extensionId && entry.origin.ref === "{hostRelease}")
    return { url: registry, extensionId: entry.extensionId };
};

export const listProjectExtensionInventory = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  signal?: AbortSignal,
  registryOrigins = false,
  installedOnly = false,
) => {
  signal?.throwIfAborted();
  // Every availability decision and marketplace row belongs to the same verified catalog read.
  const catalog = installedOnly
    ? undefined
    : await (deps.extensionUpgradeService?.getCatalog?.() ?? getExtensionCatalog());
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
              (catalog
                ? await deps.extensionUpgradeService?.canUpgrade(installedSource, catalog)
                : Boolean(linked && (await linkedFolderChanged(linked))))),
          hasPublishedAlternative:
            !restriction?.sourceRestriction &&
            instance.enabled &&
            !!catalog &&
            (await deps.extensionUpgradeService?.hasPublishedAlternative?.(installedSource, catalog)),
        }),
        ...(catalog?.extensions.some(
          (entry) => entry.extensionId === installedSource.extension_id && entry.origin.kind === "registry",
        ) && { visibility: "public" as const }),
        ...restriction,
      };
    }),
  );
  if (!catalog) return { extensions, marketplace: [], upgradeConcurrency: extensionUpgradeConcurrency };

  const installedNames = new Set(installedRecords.map(({ installedSource }) => installedSource.install_name));
  const installedIds = new Set(installedRecords.map(({ installedSource }) => installedSource.extension_id));
  const releaseRef = deps.extensionUpgradeService?.registry ? undefined : deps.extensionUpgradeService?.releaseRef;
  // Older SDKs only declared Git origins. Preserve their known catalog rows;
  // clients opting into registry origins can also discover registry-only tools.
  const legacy = registryOrigins ? undefined : await getExtensionCatalog();
  const entries = registryOrigins
    ? catalog.extensions
    : catalog.extensions.filter(
        (entry) =>
          entry.origin.kind === "git" ||
          legacy!.extensions.some((old) => old.extensionId === entry.extensionId && old.origin.kind === "git"),
      );
  const marketplace = await Promise.all(
    entries
      .filter((extension) => extension.listed !== false)
      .map(async (extension) => {
        // Resolve display bytes against their real provenance before shaping the legacy origin.
        const recorded = legacy?.extensions.find(
          (old) => old.extensionId === extension.extensionId && old.origin.kind === "git",
        );
        const origin = extension.origin.kind === "registry" && recorded ? recorded.origin : extension.origin;
        return {
          installName: extension.installName,
          extensionId: extension.extensionId,
          icon: await resolveCatalogIcon(extension),
          displayName: extension.displayName,
          ...(extension.extensionPack
            ? { extensionPack: currentPackMembers(catalogPackId(extension), extension.extensionPack) }
            : {}),
          description: extension.description,
          origin: {
            kind: origin.kind,
            path: origin.path,
            // Catalog entries that follow the host release show the release they install.
            ref: origin.ref === "{hostRelease}" ? (releaseRef ?? origin.ref) : origin.ref,
            url: origin.url,
          },
          publisher: extension.extensionId?.split(".")[0] ?? extension.publisher,
          author:
            extension.extensionId || extension.publisher
              ? { kind: "publisher" as const, publisher: extension.extensionId?.split(".")[0] ?? extension.publisher! }
              : undefined,
          visibility:
            extension.origin.kind === "registry"
              ? ("public" as const)
              : publicExtensionVisibility(extension.extensionId),
          registry: catalogRegistry(extension, deps.extensionUpgradeService?.registry),
          installed:
            installedNames.has(extension.installName) ||
            Boolean(extension.extensionId && installedIds.has(extension.extensionId)),
        };
      }),
  );
  return { extensions, marketplace, upgradeConcurrency: extensionUpgradeConcurrency };
};
