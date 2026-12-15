import type { createInstalledExtensionSourcesDBService } from "pstdio-db";
import { parseRegistrySourceRef } from "pstdio-extensions/distribution";
import type { ExtensionInstallations } from "../../services/extension-installations";
import type { createExtensionService } from "../../services/extension-service";
import type { createExtensionUpgradeService } from "../../services/extension-upgrade-service";
import { withCatalogSourceInstallation } from "./catalog-source-installation";
import { installExtensionPack } from "./install-extension-pack";
import { toExtensionEnableInput } from "./install-extension-source";
import { getInstalledUserSources } from "./installed-user-extensions";
import { compatibilityError } from "./project-extension-instance";
import { isRetiredExtension } from "./retired-extensions";

const assertCompatibleCatalogSource = (source: Parameters<typeof compatibilityError>[0]) => {
  const incompatible = compatibilityError(source);
  if (incompatible) throw new Error(incompatible.message);
};

export const createSingleCatalogInstaller =
  (input: {
    extensionService: ReturnType<typeof createExtensionService>;
    afterInstall?: (id: string, projectId: string) => Promise<void>;
    installedExtensionSourcesService: Pick<ReturnType<typeof createInstalledExtensionSourcesDBService>, "list">;
    extensionUpgradeService: Pick<
      ReturnType<typeof createExtensionUpgradeService>,
      "installSource" | "getCatalog" | "registry"
    >;
  }) =>
  async (installName: string, signal: AbortSignal, projectId: string) => {
    const extensionId = installName;
    if (!isExtensionId(extensionId)) throw new Error(`Unknown PSX extension: ${extensionId}`);
    const matchesSource = (source: { extension_id: string }) => source.extension_id === extensionId;
    signal.throwIfAborted();
    const instances = await input.extensionService.listProjectExtensionInstances(projectId);
    const attached = instances.filter(({ installedSource }) => matchesSource(installedSource));
    let selected = attached.find(({ instance }) => instance.enabled);
    if (!selected && attached.length > 1)
      throw new Error(`Choose a provider for ${extensionId} in Extensions before continuing.`);
    selected ??= attached[0];
    if (!selected) {
      const installed = await withCatalogSourceInstallation(input.extensionService, extensionId, async () => {
        signal.throwIfAborted();
        const matches = (await getInstalledUserSources(input.installedExtensionSourcesService)).filter(matchesSource);
        if (matches.length) {
          const [source] = matches;
          const recorded = parseRegistrySourceRef(source?.source_ref);
          if (
            matches.length !== 1 ||
            source?.source_kind !== "registry" ||
            recorded?.id !== extensionId ||
            recorded.registry !== input.extensionUpgradeService.registry
          )
            throw new Error(`Choose a source for ${extensionId} in Extensions before enabling it in this project.`);
          return source;
        }
        const source = await input.extensionUpgradeService.installSource(projectId, {
          source: { kind: "catalog", name: installName },
        });
        return input.extensionService.registerInstalledSource({
          installName: source.installName,
          ...toExtensionEnableInput(source),
        });
      });
      assertCompatibleCatalogSource(installed);
      selected =
        (await input.extensionService.attachRegisteredSourceForProject({
          projectId,
          installedSourceId: installed.id,
        })) ?? undefined;
    }
    if (!selected) throw new Error(`Catalog extension is unavailable: ${installName}`);
    assertCompatibleCatalogSource(selected.installedSource);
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

const isExtensionId = (id: string) => /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(id) && !isRetiredExtension(id);

/** Validates every name before accepting any, then returns once the selections are durable. */
export const enqueueCatalogExtensions = async (
  jobs: ExtensionInstallations,
  installNames: string[],
  projectId: string,
  registry?: Pick<ReturnType<typeof createExtensionUpgradeService>, "getCatalog" | "registry">,
) => {
  const names = [...new Set(installNames)];
  // Older extensions including Onboarding submit short names through the SDK.
  // Resolve only unique matches in PSX. Never infer a publisher from a local folder.
  const catalog = names.some((name) => !isExtensionId(name)) ? await registry?.getCatalog() : undefined;
  const entries = names.map((name) => {
    if (isExtensionId(name)) return { installName: name, displayName: name, extensionId: name };
    const matches = catalog?.extensions.filter((entry) => entry.extensionId.split(".")[1] === name);
    if (matches?.length !== 1) throw new Error(`Use a publisher-qualified PSX ID for ${name}.`);
    const { extensionId, displayName } = matches[0]!;
    return { installName: extensionId, displayName, extensionId };
  });
  for (const entry of entries) jobs.enqueue({ ...entry, projectId });
  await jobs.flush();
};
