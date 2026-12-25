import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import type { ExtensionSetupWarning } from "pst-api-contracts";
import {
  type ExtensionApiMode,
  legacyExtensionApi,
  matchesExtensionInstallName,
} from "pst-api-contracts/extension-host";
import { resolvePstHome } from "pst-paths";
import { apiLogger } from "../../lib/logger";
import { traceSetupPhase } from "../../lib/setup-phase";
import { adoptWorkspacesTool } from "../extensions/adopt-workspaces-tool";
import { AlwaysEnabledExtensionError } from "../extensions/always-on-extensions";
import { sourceFor, sourceModeDefaultEntry, starterIdentity } from "../extensions/default-extension-entries";
import {
  installMissingDefaultExtensions,
  registerInstalledExtensionSources,
  resolveDefaultExtensionsConfig,
  syncInstalledExtensionsForProject,
} from "../extensions/default-extensions";
import { hashExtensionSourceAsync } from "../extensions/extension-preparation";
import { withProjectExtensionChoices } from "../extensions/project-extension-choices";
import { createProjectExtensionLifecycle } from "../extensions/project-extension-lifecycle";
import { openPublishedCatalog } from "../extensions/publication/catalog";
import { hasPublishedChoice } from "../extensions/publication/catalog-access";
import { matchesInstalledRelease } from "../extensions/verified-install-origin";
import { scheduleProjectWorkspaceProvisioning } from "../workspaces/provision-coordinator";
import type { ProjectsRouteDeps } from "./deps";

const enableDefaultPack = (deps: ProjectsRouteDeps, projectId: string, preserved: Set<string>, instanceId: string) =>
  withProjectExtensionChoices(deps.extensionService, projectId, async () => {
    // Read the current provider under the same lock used by explicit selection and disablement.
    const records = await deps.extensionService.listProjectExtensionInstances(projectId);
    const selected = records.find(({ instance }) => instance.id === instanceId);
    if (!selected) return;
    const { instance, installedSource } = selected;
    const key = {
      scope: "project" as const,
      scope_id: projectId,
      extension_id: "pstdio",
      key: `default-pack-pending:${installedSource.id}`,
    };
    const pending = (await deps.preferencesDBService.get(key))?.value === true;
    const chosenAway =
      records.some(
        (other) =>
          other.instance.enabled &&
          other.instance.id !== instance.id &&
          other.installedSource.extension_id === installedSource.extension_id,
      ) ||
      (!instance.enabled &&
        (await deps.extensionService.hasDefaultSourceChoice(projectId, installedSource.extension_id)));
    if ((preserved.has(installedSource.extension_id) && !pending) || chosenAway) {
      if (pending && chosenAway) await deps.preferencesDBService.remove(key);
      return;
    }
    await deps.preferencesDBService.set({ ...key, project_id: projectId, sync: "device", value: true });
    // Default setup can already own the workspace queue. Never await another pass on that queue.
    const enabled = await createProjectExtensionLifecycle({
      ...deps,
      provisionProjectWorkspaces: async () => scheduleProjectWorkspaceProvisioning(deps, projectId),
    }).setEnabled(projectId, instance.id, true, {
      defaultSelection: true,
    });
    if (enabled) await deps.preferencesDBService.remove(key);
  });

type InstalledSource = Awaited<
  ReturnType<ProjectsRouteDeps["extensionService"]["listProjectExtensionInstances"]>
>[number]["installedSource"];

const matchesWorkspaceStarter = async (source: InstalledSource, registry?: string) => {
  if (
    process.env.PSTDIO_DISABLE_EMBED_MANIFEST !== "1" ||
    source.source_kind !== "local_path" ||
    source.source_ref ||
    !source.source_hash
  )
    return false;
  const path = sourceFor(await sourceModeDefaultEntry(source.extension_id, false, registry && `psx:${registry}`));
  return (
    isAbsolute(path) &&
    source.source_hash === (await hashExtensionSourceAsync(path)) &&
    source.source_hash === (await hashExtensionSourceAsync(source.source_path))
  );
};

const canAdoptDefault = async (
  names: { name: string; source: string }[],
  source: InstalledSource,
  restored: boolean,
  extensionApiMode: ExtensionApiMode = legacyExtensionApi,
  registry?: string,
) => {
  // Restored repo folders have a separate, restricted discovery pass.
  if (restored && dirname(resolve(source.source_path)) !== join(resolvePstHome(), "extensions")) return false;
  const candidate = { extensionId: source.extension_id, installName: source.install_name };
  const selected = names.find(({ name }) => matchesExtensionInstallName(candidate, name));
  if (!selected) return false;
  const starter = starterIdentity(selected.source);
  if (!starter) return true;
  if (source.extension_id !== starter) return false;
  if (await matchesWorkspaceStarter(source, registry)) return true;
  return matchesInstalledRelease(source, starter, registry, extensionApiMode);
};

const enableDefaultProjectExtensions = async (
  deps: ProjectsRouteDeps,
  projectId: string,
  existingExtensionIds: Set<string>,
  recoveredChoices: Set<string> | undefined,
) => {
  const defaults = await resolveDefaultExtensionsConfig();
  const names = defaults.defaultExtensions
    .map((entry) => {
      const source = sourceFor(entry);
      const name = typeof entry === "string" ? basename(entry) : (entry.installName ?? basename(source));
      return { name, source };
    })
    .reverse();
  const extensions = await deps.extensionService.listProjectExtensionInstances(projectId);
  for (const { instance, installedSource } of extensions) {
    const pack = (installedSource.manifest_json as { extensionPack?: string[] } | null)?.extensionPack;
    if (recoveredChoices?.has(installedSource.extension_id) || (instance.enabled && !pack)) continue;
    if (
      !(await canAdoptDefault(
        names,
        installedSource,
        !!recoveredChoices,
        deps.extensionApiMode,
        deps.extensionUpgradeService?.registry,
      ))
    )
      continue;
    try {
      if (pack) await enableDefaultPack(deps, projectId, existingExtensionIds, instance.id);
      else if (recoveredChoices) {
        // Discovery creates disabled instances before validation. Only adopt a device default
        // after validation succeeds and if no one has chosen a provider or disabled it.
        await deps.extensionService.adoptDefaultSourceForProject(projectId, installedSource.id);
      } else if (!existingExtensionIds.has(installedSource.extension_id))
        await deps.extensionService.setProjectExtensionEnabled(instance.id, true);
    } catch (error) {
      // Discovery has already enabled the required provider. Leave alternate copies off.
      if (!(error instanceof AlwaysEnabledExtensionError)) throw error;
    }
  }
};

const messageFromError = (error: unknown) => (error instanceof Error ? error.message : String(error));

const createExtensionWarning = (extension: string, error: unknown): ExtensionSetupWarning => ({
  code: "extension_setup_failed",
  extension,
  message: messageFromError(error),
});

const logExtensionWarning = (warning: ExtensionSetupWarning) => {
  apiLogger.warn(
    {
      code: warning.code,
      event: "projects.extension_setup.warning",
      extension: warning.extension,
      message: warning.message,
    },
    "Project extension setup warning",
  );
};

export const prepareDefaultProjectExtensions = async (deps: ProjectsRouteDeps) => {
  const warnings: ExtensionSetupWarning[] = [];
  const addWarning = (warning: ExtensionSetupWarning) => {
    warnings.push(warning);
    logExtensionWarning(warning);
  };

  try {
    await installMissingDefaultExtensions({
      extensionApiMode: deps.extensionApiMode,
      registerInstalledSources: (installed) =>
        traceSetupPhase("project.extension_register", {}, () =>
          registerInstalledExtensionSources(deps.extensionService, installed),
        ),
      forceSourceDefaults: process.env.PSTDIO_DISABLE_EMBED_MANIFEST === "1",
      onInstallFailure: ({ error, installName }) => addWarning(createExtensionWarning(installName, error)),
      releaseRef: deps.extensionUpgradeService?.releaseRef,
    });
  } catch (error) {
    addWarning(createExtensionWarning("default extensions", error));
  }
  return warnings;
};

// Read selectors individually after discovery. A removed tool has a tombstone that list() omits.
export const publishedChoices = async (deps: ProjectsRouteDeps, projectId: string, ids: string[]) => {
  const catalog = await openPublishedCatalog(deps, projectId);
  const preserved = new Set<string>();
  for (const id of new Set(ids)) {
    if (await hasPublishedChoice(catalog, id)) preserved.add(id);
  }
  return preserved;
};

export const setupProjectExtensions = async (
  deps: ProjectsRouteDeps,
  projectId: string,
  installDefaults: boolean,
  preservedExtensionIds = new Set<string>(),
  preservePublished = false,
) => {
  const warnings = installDefaults ? await prepareDefaultProjectExtensions(deps) : [];
  const addWarning = (warning: ExtensionSetupWarning) => {
    warnings.push(warning);
    logExtensionWarning(warning);
  };

  await traceSetupPhase("project.extension_sync", { project_id: projectId }, () =>
    syncInstalledExtensionsForProject({
      extensionApiMode: deps.extensionApiMode,
      extensionService: deps.extensionService,
      onLoadFailure: ({ error, installName }) => addWarning(createExtensionWarning(installName, error)),
      projectId,
    }),
  );
  await traceSetupPhase("project.extension_enable", { project_id: projectId }, async () => {
    let published: Set<string> | undefined;
    if (preservePublished) {
      const instances = await deps.extensionService.listProjectExtensionInstances(projectId);
      const ids = instances.map(({ installedSource }) => installedSource.extension_id);
      published = await publishedChoices(deps, projectId, ids);
    }
    await enableDefaultProjectExtensions(deps, projectId, preservedExtensionIds, published);
  });
  await adoptWorkspacesTool(deps, projectId);

  return warnings;
};

export const recordNewProjectExtensionDefaults = async (deps: ProjectsRouteDeps, projectId: string) => {
  // Only projects created before Terminal was extracted need to inherit the built-in tool.
  await deps.extensionService.recordDefaultSourceChoice(projectId, "pstdio.pstdio-terminal");
};

export const retryProjectExtensions = async (deps: ProjectsRouteDeps, projectId: string, preservePublished = false) => {
  // Cloud recovery may stop between discovery and the first enable. Pack retries check
  // explicit disables under the choice lock, so only preserve already enabled providers.
  const existingInstances = await deps.extensionService.listProjectExtensionInstances(projectId);
  return setupProjectExtensions(
    deps,
    projectId,
    true,
    new Set(
      existingInstances
        .filter(({ instance }) => !preservePublished || instance.enabled)
        .map(({ installedSource }) => installedSource.extension_id),
    ),
    preservePublished,
  );
};
