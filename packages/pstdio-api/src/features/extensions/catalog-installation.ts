import { type ExtensionApiMode, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import type { createInstalledExtensionSourcesDBService } from "pstdio-db";
import type { ExtensionInstallations } from "../../services/extension-installations";
import type { createExtensionService } from "../../services/extension-service";
import type { createExtensionUpgradeService } from "../../services/extension-upgrade-service";
import { ExtensionUpgradeUnavailableError } from "../../services/extension-upgrade-unavailable-error";
import { withCatalogSourceInstallation } from "./catalog-source-installation";
import { installExtensionPack } from "./install-extension-pack";
import { toExtensionEnableInput } from "./install-extension-source";
import { getInstalledUserSources } from "./installed-user-extensions";
import { compatibilityError } from "./project-extension-instance";
import { isRetiredExtension } from "./retired-extensions";
import { matchesInstalledRelease } from "./verified-install-origin";

const assertCompatibleCatalogSource = (
  source: Parameters<typeof compatibilityError>[0],
  extensionApiMode: ExtensionApiMode = legacyExtensionApi,
) => {
  const incompatible = compatibilityError(source, { extensionApiMode });
  if (incompatible) throw new Error(incompatible.message);
};

const assertPublishedMember = async (
  source: { source_kind: string; source_path: string; source_ref: string | null },
  extensionId: string,
  registry?: string,
) => {
  if (await matchesInstalledRelease(source, extensionId, registry)) return;
  throw new ExtensionUpgradeUnavailableError(
    `Choose a source for ${extensionId} in Extensions before enabling it in this project.`,
  );
};

export const createSingleCatalogInstaller =
  (input: {
    extensionService: ReturnType<typeof createExtensionService>;
    afterInstall?: (id: string, projectId: string) => Promise<void>;
    installedExtensionSourcesService: Pick<ReturnType<typeof createInstalledExtensionSourcesDBService>, "list">;
    extensionUpgradeService: Pick<ReturnType<typeof createExtensionUpgradeService>, "installSource" | "registry"> & {
      extensionApiMode?: ExtensionApiMode;
    };
  }) =>
  async (installName: string, signal: AbortSignal, projectId: string, directSelection = false) => {
    const extensionId = installName;
    if (!isExtensionId(extensionId)) throw new Error(`Unknown PSX extension: ${extensionId}`);
    const matchesSource = (source: { extension_id: string }) => source.extension_id === extensionId;
    signal.throwIfAborted();
    const instances = await input.extensionService.listProjectExtensionInstances(projectId);
    const attached = instances.filter(({ installedSource }) => matchesSource(installedSource));
    let selected = attached.find(({ instance }) => instance.enabled);
    if (!selected && attached.length > 1)
      throw new Error(`Choose a provider for ${extensionId} in Extensions before continuing.`);
    // Indirect selections from Onboarding and packs must not activate disabled private copies.
    if (!selected && attached[0] && !directSelection)
      await assertPublishedMember(attached[0].installedSource, extensionId, input.extensionUpgradeService.registry);
    selected ??= attached[0];
    if (!selected) {
      const installed = await withCatalogSourceInstallation(input.extensionService, extensionId, async () => {
        signal.throwIfAborted();
        const matches = (await getInstalledUserSources(input.installedExtensionSourcesService)).filter(matchesSource);
        if (matches.length) {
          if (matches.length !== 1)
            throw new ExtensionUpgradeUnavailableError(
              `Choose a provider for ${extensionId} in Extensions before continuing.`,
            );
          const source = matches[0]!;
          await assertPublishedMember(source, extensionId, input.extensionUpgradeService.registry);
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
      assertCompatibleCatalogSource(installed, input.extensionUpgradeService.extensionApiMode);
      selected =
        (await input.extensionService.attachRegisteredSourceForProject({
          projectId,
          installedSourceId: installed.id,
        })) ?? undefined;
    }
    if (!selected) throw new Error(`Catalog extension is unavailable: ${installName}`);
    assertCompatibleCatalogSource(selected.installedSource, input.extensionUpgradeService.extensionApiMode);
    signal.throwIfAborted();
    if (!selected.instance.enabled) await input.extensionService.setProjectExtensionEnabled(selected.instance.id, true);
    await input.afterInstall?.(selected.installedSource.extension_id, projectId);
    const manifest = selected.installedSource.manifest_json as { extensionPack?: string[] };
    return { id: selected.installedSource.extension_id, extensionPack: manifest.extensionPack };
  };

export const createCatalogInstaller = (input: Parameters<typeof createSingleCatalogInstaller>[0]) => {
  const install = createSingleCatalogInstaller(input);
  return (name: string, signal: AbortSignal, projectId: string, directSelection = false) =>
    installExtensionPack(name, (member) => install(member, signal, projectId, directSelection && member === name));
};

const isExtensionId = (id: string) => /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(id) && !isRetiredExtension(id);

// These exact names shipped in Onboarding. A marketplace suffix match can
// point at a different publisher, even when it happens to be unique.
const onboardingHarnesses = new Set(["harness-codex", "harness-claude-code", "harness-open-code", "harness-pi"]);

/** Validates every name before accepting any, then returns once the selections are durable. */
export const enqueueCatalogExtensions = async (
  jobs: ExtensionInstallations,
  installNames: string[],
  projectId: string,
  callerId?: string,
) => {
  const ids = new Set(
    installNames.map((name) => {
      if (callerId === "pstdio.onboarding" && onboardingHarnesses.has(name)) return `pstdio.${name}`;
      if (!isExtensionId(name)) throw new Error(`Use a publisher-qualified PSX ID for ${name}.`);
      return name;
    }),
  );
  const direct = callerId !== "pstdio.onboarding";
  for (const id of ids) jobs.enqueue({ installName: id, displayName: id, extensionId: id, projectId, direct });
  await jobs.flush();
};
