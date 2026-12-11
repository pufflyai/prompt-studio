import {
  type ExtensionApiMode,
  legacyExtensionApi,
  matchesExtensionInstallName,
} from "pstdio-api-contracts/extension-host";
import type { createInstalledExtensionSourcesDBService } from "pstdio-db";
import { createRegistryClient } from "pstdio-extensions/distribution";
import type { ExtensionInstallations } from "../../services/extension-installations";
import type { createExtensionService } from "../../services/extension-service";
import type { createExtensionUpgradeService } from "../../services/extension-upgrade-service";
import { withCatalogSourceInstallation } from "./catalog-source-installation";
import { findExtensionCatalogEntry, selectExtensionCatalogEntry } from "./extension-catalog";
import { installExtensionPack } from "./install-extension-pack";
import { toExtensionEnableInput } from "./install-extension-source";
import { getInstalledUserSources } from "./installed-user-extensions";
import { compatibilityError } from "./project-extension-instance";

const assertCompatibleCatalogSource = (
  source: Parameters<typeof compatibilityError>[0],
  extensionApiMode: ExtensionApiMode,
) => {
  const incompatible = compatibilityError(source, { extensionApiMode });
  if (incompatible) throw new Error(incompatible.message);
};

export const createSingleCatalogInstaller =
  (input: {
    extensionApiMode?: ExtensionApiMode;
    extensionService: ReturnType<typeof createExtensionService>;
    afterInstall?: (id: string, projectId: string) => Promise<void>;
    installedExtensionSourcesService: Pick<ReturnType<typeof createInstalledExtensionSourcesDBService>, "list">;
    extensionUpgradeService: Pick<
      ReturnType<typeof createExtensionUpgradeService>,
      "installSource" | "getCatalog" | "registry"
    > & { extensionApiMode?: ExtensionApiMode };
  }) =>
  async (installName: string, signal: AbortSignal, projectId: string) => {
    const mode = input.extensionApiMode ?? input.extensionUpgradeService.extensionApiMode ?? legacyExtensionApi;
    const entry = selectExtensionCatalogEntry(await input.extensionUpgradeService.getCatalog(), installName);
    const extensionId =
      entry?.extensionId ?? (/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(installName) ? installName : undefined);
    if (!entry && !extensionId) throw new Error(`Unknown extension: ${installName}`);
    const matchesSource = (source: { extension_id: string; install_name: string }) => {
      if (extensionId) return source.extension_id === extensionId;
      if (!entry || (entry.publisher && !source.extension_id.startsWith(`${entry.publisher}.`))) return false;
      return (
        source.extension_id.split(".")[1] === entry.installName ||
        matchesExtensionInstallName(
          { extensionId: source.extension_id, installName: source.install_name },
          entry.installName,
        )
      );
    };
    signal.throwIfAborted();
    const instances = await input.extensionService.listProjectExtensionInstances(projectId);
    const known = [
      ...instances.map(({ installedSource }) => installedSource),
      ...(await getInstalledUserSources(input.installedExtensionSourcesService)),
    ].filter(matchesSource);
    if (new Set(known.map((source) => source.extension_id)).size > 1)
      throw new Error(`Extension install name is ambiguous: ${installName}. Use a publisher-qualified catalog entry.`);
    let selected = instances.find(({ installedSource }) => matchesSource(installedSource));
    if (!selected) {
      const installed = await withCatalogSourceInstallation(
        input.extensionService,
        extensionId ?? installName,
        async () => {
          signal.throwIfAborted();
          const matches = (await getInstalledUserSources(input.installedExtensionSourcesService)).filter(matchesSource);
          if (new Set(matches.map((source) => source.extension_id)).size > 1)
            throw new Error(
              `Extension install name is ambiguous: ${installName}. Use a publisher-qualified catalog entry.`,
            );
          if (matches[0]) return matches[0];
          const source = await input.extensionUpgradeService.installSource(projectId, {
            source: { kind: "catalog", name: installName },
          });
          return input.extensionService.registerInstalledSource({
            installName: source.installName,
            ...toExtensionEnableInput(source),
          });
        },
      );
      assertCompatibleCatalogSource(installed, mode);
      selected =
        (await input.extensionService.attachRegisteredSourceForProject({
          projectId,
          installedSourceId: installed.id,
        })) ?? undefined;
    }
    if (!selected) throw new Error(`Catalog extension is unavailable: ${installName}`);
    assertCompatibleCatalogSource(selected.installedSource, mode);
    signal.throwIfAborted();
    if (!selected.instance.enabled) await input.extensionService.setProjectExtensionEnabled(selected.instance.id, true);
    await input.afterInstall?.(selected.installedSource.extension_id, projectId);
    const manifest = selected.installedSource.manifest_json as { extensionPack?: string[] };
    return { id: selected.installedSource.extension_id, extensionPack: manifest.extensionPack };
  };

export const createCatalogInstaller = (input: Parameters<typeof createSingleCatalogInstaller>[0]) => {
  const install = createSingleCatalogInstaller(input);
  return (name: string, signal: AbortSignal, projectId: string) =>
    installExtensionPack(name, (member) => install(member, signal, projectId));
};

/** Validates every name before accepting any, then returns once the selections are durable. */
export const enqueueCatalogExtensions = async (
  jobs: ExtensionInstallations,
  installNames: string[],
  projectId: string,
  registry?: Pick<ReturnType<typeof createExtensionUpgradeService>, "getCatalog" | "registry"> & {
    extensionApiMode?: ExtensionApiMode;
  },
) => {
  const entries = await Promise.all(
    [...new Set(installNames)].map(async (installName) => {
      const catalog = registry && (await registry.getCatalog());
      const entry = catalog
        ? selectExtensionCatalogEntry(catalog, installName)
        : await findExtensionCatalogEntry(installName);
      if (entry) return { installName, displayName: entry.displayName, extensionId: entry.extensionId };
      if (registry?.registry && /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(installName)) {
        await createRegistryClient(registry.registry).latest(
          installName,
          (registry.extensionApiMode ?? legacyExtensionApi).apiVersion,
        );
        return { installName, displayName: installName, extensionId: installName };
      }
      throw new Error(`Unknown extension: ${installName}`);
    }),
  );
  for (const entry of entries) jobs.enqueue({ ...entry, projectId });
  await jobs.flush();
};
