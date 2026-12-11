import { basename } from "node:path";
import type { ExtensionSetupWarning } from "pstdio-api-contracts";
import { matchesExtensionInstallName } from "pstdio-api-contracts/extension-host";
import { apiLogger } from "../../lib/logger";
import { traceSetupPhase } from "../../lib/setup-phase";
import { adoptWorkspacesTool } from "../extensions/adopt-workspaces-tool";
import { AlwaysEnabledExtensionError } from "../extensions/always-on-extensions";
import {
  installMissingDefaultExtensions,
  registerInstalledExtensionSources,
  resolveDefaultExtensionsConfig,
  syncInstalledExtensionsForProject,
} from "../extensions/default-extensions";
import { createProjectExtensionLifecycle } from "../extensions/project-extension-lifecycle";
import type { ProjectsRouteDeps } from "./deps";

const enableDefaultProjectExtensions = async (
  deps: ProjectsRouteDeps,
  projectId: string,
  existingExtensionIds: Set<string>,
) => {
  const defaults = await resolveDefaultExtensionsConfig();
  const names = new Set(
    defaults.defaultExtensions.map((entry) =>
      typeof entry === "string" ? basename(entry) : (entry.installName ?? basename(entry.source)),
    ),
  );
  const extensions = await deps.extensionService.listProjectExtensionInstances(projectId);
  const lifecycle = createProjectExtensionLifecycle(deps);
  for (const { instance, installedSource } of extensions) {
    const pack = (installedSource.manifest_json as { extensionPack?: string[] } | null)?.extensionPack;
    if (
      (instance.enabled && !pack) ||
      existingExtensionIds.has(installedSource.extension_id) ||
      ![...names].some((name) =>
        matchesExtensionInstallName(
          { extensionId: installedSource.extension_id, installName: installedSource.install_name },
          name,
        ),
      )
    )
      continue;
    try {
      if (pack) await lifecycle.setEnabled(projectId, instance.id, true);
      else await deps.extensionService.setProjectExtensionEnabled(instance.id, true);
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

export const setupProjectExtensions = async (
  deps: ProjectsRouteDeps,
  projectId: string,
  installDefaults: boolean,
  preservedExtensionIds = new Set<string>(),
) => {
  const warnings = installDefaults ? await prepareDefaultProjectExtensions(deps) : [];
  const addWarning = (warning: ExtensionSetupWarning) => {
    warnings.push(warning);
    logExtensionWarning(warning);
  };

  await traceSetupPhase("project.extension_sync", { project_id: projectId }, () =>
    syncInstalledExtensionsForProject({
      extensionService: deps.extensionService,
      onLoadFailure: ({ error, installName }) => addWarning(createExtensionWarning(installName, error)),
      projectId,
    }),
  );
  await traceSetupPhase("project.extension_enable", { project_id: projectId }, () =>
    enableDefaultProjectExtensions(deps, projectId, preservedExtensionIds),
  );
  await adoptWorkspacesTool(deps, projectId);

  return warnings;
};

export const recordNewProjectExtensionDefaults = async (deps: ProjectsRouteDeps, projectId: string) => {
  // Only projects created before Terminal was extracted need to inherit the built-in tool.
  await deps.extensionService.recordDefaultSourceChoice(projectId, "pstdio.pstdio-terminal");
};

export const retryProjectExtensions = async (deps: ProjectsRouteDeps, projectId: string) => {
  // Discovery can register disabled instances before first setup; only retries have prior choices to preserve.
  const existingInstances = await deps.extensionService.listProjectExtensionInstances(projectId);
  return setupProjectExtensions(
    deps,
    projectId,
    true,
    new Set(existingInstances.map(({ installedSource }) => installedSource.extension_id)),
  );
};
