import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import type { RouteDeps } from "../features/deps";
import { adoptWorkspacesTool, combinedWorkspacesSource } from "../features/extensions/adopt-workspaces-tool";
import { needsBuiltInGitRecovery } from "../features/extensions/built-in-git-workspaces";
import {
  type DefaultExtensionEntry,
  installDefaultExtensions,
  registerInstalledExtensionSources,
  syncInstalledExtensionsForProjects,
} from "../features/extensions/default-extensions";
import { resolveDefaultExtensionsConfig } from "../features/extensions/default-extensions-config";
import { createExtensionReleasePrefetcher } from "../features/extensions/extension-release-prefetch";
import { refreshProjectSkillsInRepos } from "../features/extensions/extension-skill-cleanup";
import { syncRepoExtensionsForProjectFolder } from "../features/extensions/repo-extensions";
import { resumeRestoredFolderSetup } from "../features/projects/project-folder";
import { listBlockedProjectFolders } from "../features/runtime/folder-access";
import { resolveOrphanedSessions } from "../features/sessions/startup";
import {
  inProjectWorkspaceQueue,
  maintainWorkspace,
  provisionProjectWorkspaces,
} from "../features/workspaces/provision-coordinator";
import {
  reconcileProviderWorkspaces,
  retryLocalWorkspaceResolutions,
} from "../features/workspaces/workspace-provider-reconciliation";
import { apiLogger } from "../lib/logger";
import { traceSetupPhase } from "../lib/setup-phase";
import { ProjectNotFoundError } from "../services/extension-service";
import { adoptExtractedDefaultTools } from "./extracted-default-tools";

interface StartupTaskOptions {
  onBackgroundTask?: (task: Promise<void>) => void;
  prepareDefaultExtensions?: (signal?: AbortSignal) => Promise<void>;
  recoverQueuedAutomation?: () => Promise<void>;
  recoverQueuedSessions?: () => Promise<void>;
  recoverOrphanedSessions?: (signal?: AbortSignal) => Promise<void>;
}

const registerBackgroundTask = (task: Promise<void>, options?: StartupTaskOptions) => {
  if (options?.onBackgroundTask) {
    options.onBackgroundTask(task);
    return;
  }
  void task.catch((err) =>
    apiLogger.error({ err, event: "api.startup.background.error" }, "Startup background task failed"),
  );
};

const recoverProjectWorkspaces = async <T>(
  projectId: string,
  signal: AbortSignal | undefined,
  recover: () => Promise<T>,
) => {
  try {
    signal?.throwIfAborted();
    return await recover();
  } catch (err) {
    signal?.throwIfAborted();
    apiLogger.warn(
      { err, event: "startup.workspace_recovery.error", project_id: projectId },
      "Workspace recovery failed during startup",
    );
  }
};

const reconcileProjectWorkspaces = (deps: RouteDeps, projectIds: string[], signal?: AbortSignal) => {
  return Promise.allSettled(
    // Providers can depend on the project folder. Its restore may outlast the provider retry window.
    projectIds.map((projectId) =>
      inProjectWorkspaceQueue(deps, projectId, () =>
        reconcileProviderWorkspaces(deps, projectId, { signal, retryUntilReadyMs: 5_000 }),
      ),
    ),
  )
    .then((results) => {
      for (const [index, result] of results.entries()) {
        if (result.status === "fulfilled") continue;
        apiLogger.warn(
          { err: result.reason, event: "startup.workspace_recovery.error", project_id: projectIds[index] },
          "Workspace recovery failed during startup",
        );
      }
    })
    .then(() => undefined);
};

const provisionRecoveredWorkspaces = (deps: RouteDeps, projectIds: string[], signal?: AbortSignal) =>
  Promise.allSettled(
    projectIds.map(async (projectId) => {
      if (signal?.aborted) return;
      const restored = await resumeRestoredFolderSetup(deps, projectId);
      if (signal?.aborted) return;
      await provisionProjectWorkspaces(deps, projectId, undefined, { skipWorkspaceId: restored?.id });
      if (signal?.aborted) return;
      await inProjectWorkspaceQueue(deps, projectId, async () => {
        // The ready-only pass skipped these workspaces. Recheck readiness under their file gate.
        const retried = await retryLocalWorkspaceResolutions(deps, projectId, signal);
        for (const id of retried) {
          if (signal?.aborted) return;
          await maintainWorkspace(deps, projectId, id);
        }
      });
    }),
  ).then(() => undefined);

const installName = (entry: DefaultExtensionEntry) =>
  typeof entry === "string" ? basename(entry) : (entry.installName ?? basename(entry.source));

const findRecoveryEntry = (name: "pstdio-terminal" | "workspaces", defaultExtensions: DefaultExtensionEntry[]) => {
  const configured = defaultExtensions.filter((entry) => installName(entry) === name).at(-1);
  if (configured || process.env.PSTDIO_DEFAULT_EXTENSIONS) return configured;
  return { source: `pstdio.${name}`, installName: name };
};

const findWorkspaceRecoveryEntry = async (
  deps: RouteDeps,
  projectIds: string[],
  defaultExtensions: DefaultExtensionEntry[],
  signal?: AbortSignal,
) => {
  const workspaceSource = await deps.extensionService.getInstalledSource("pstdio.workspaces");
  if (
    // Alias lookup can return another project’s private copy. Only the default
    // installation can satisfy shared recovery or reserve its destination.
    workspaceSource?.install_name === "workspaces" &&
    workspaceSource.extension_id === "pstdio.workspaces" &&
    existsSync(join(workspaceSource.source_path, "package.json")) &&
    (workspaceSource.source_kind !== "registry" ||
      (await combinedWorkspacesSource(workspaceSource.source_path, deps.extensionApiMode).catch(() => false)))
  )
    return;
  const needsWorkspaceUpgrade = (
    await Promise.all(
      projectIds.map((projectId) =>
        recoverProjectWorkspaces(projectId, signal, async () => {
          const records = await deps.extensionService.listProjectExtensionInstances(projectId);
          return (
            records.some(
              ({ instance, installedSource }) =>
                instance.enabled && installedSource.extension_id === "pstdio.git-workspaces",
            ) || (await needsBuiltInGitRecovery(deps, projectId, records))
          );
        }),
      ),
    )
  ).some(Boolean);

  if (!needsWorkspaceUpgrade) return;
  return findRecoveryEntry("workspaces", defaultExtensions);
};

const ensureDefaultExtensionsInstalled = async (deps: RouteDeps, signal?: AbortSignal) => {
  const sourceMode = process.env.PSTDIO_DISABLE_EMBED_MANIFEST === "1";
  const projects = await deps.projectService.list();
  try {
    let env = process.env;
    if (projects.length) {
      const { defaultExtensions } = await resolveDefaultExtensionsConfig();
      const recovery: DefaultExtensionEntry[] = [];
      const terminalChoices = await Promise.all(
        projects.map(({ id }) => deps.extensionService.hasDefaultSourceChoice(id, "pstdio.pstdio-terminal")),
      );
      if (!terminalChoices.every(Boolean)) {
        const terminal = findRecoveryEntry("pstdio-terminal", defaultExtensions);
        if (terminal) recovery.push(terminal);
      }
      const workspace = await findWorkspaceRecoveryEntry(
        deps,
        projects.map(({ id }) => id),
        defaultExtensions,
        signal,
      );
      if (workspace) recovery.push(workspace);
      const entries = sourceMode
        ? [
            ...defaultExtensions.filter((entry) => !recovery.some((tool) => installName(tool) === installName(entry))),
            ...recovery,
          ]
        : recovery;
      if (!entries.length) return [];
      env = { ...process.env, PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify(entries) };
    }
    return await installDefaultExtensions({
      extensionApiMode: deps.extensionApiMode,
      env,
      registerInstalledSources: (installed) =>
        traceSetupPhase("default_extensions.register", {}, () =>
          registerInstalledExtensionSources(deps.extensionService, installed),
        ),
      forceSourceDefaults: sourceMode,
      prefetchRepoDefault:
        !sourceMode && !projects.length && !env.PSTDIO_DEFAULT_EXTENSIONS
          ? createExtensionReleasePrefetcher().prefetch
          : undefined,
      onInstallFailure: ({ error, installName, source }) => {
        if (signal?.aborted) return;
        apiLogger.warn(
          {
            err: error,
            event: "startup.default_extension_install.warning",
            extension: installName,
            source,
          },
          "Default extension install failed during startup",
        );
      },
      releaseRef: deps.extensionUpgradeService.releaseRef,
      signal,
    });
  } catch (err) {
    if (!signal?.aborted)
      apiLogger.warn(
        { err, event: "startup.default_extension_install.error" },
        "Default extension install failed during startup",
      );
    return [];
  }
};

const reportBlockedFolders = async (deps: RouteDeps, signal?: AbortSignal) => {
  const folders = await listBlockedProjectFolders(deps, signal);
  if (!folders.length) return;
  apiLogger.error(
    { event: "runtime.folder_access.blocked", folders },
    "The operating system does not let this runtime read some project folders. On macOS it applies the permissions of the app that started the runtime. Restart Prompt Studio from the desktop app.",
  );
};

export const runStartupTasks = async (deps: RouteDeps, signal?: AbortSignal, options?: StartupTaskOptions) => {
  const defaultExtensionPreparation = (async () => {
    signal?.throwIfAborted();
    if (options?.prepareDefaultExtensions) {
      await options.prepareDefaultExtensions(signal);
      return [];
    }
    return ensureDefaultExtensionsInstalled(deps, signal);
  })();
  registerBackgroundTask(
    defaultExtensionPreparation.then(() => undefined),
    options,
  );
  const projectIds = (await deps.projectService.list()).map((project) => project.id);
  signal?.throwIfAborted();
  await reconcileProjectWorkspaces(deps, projectIds, signal);
  signal?.throwIfAborted();
  await options?.recoverQueuedSessions?.();
  const recoverOrphaned = options?.recoverOrphanedSessions ?? ((signal) => resolveOrphanedSessions(deps, signal));
  registerBackgroundTask(recoverOrphaned(signal), options);
  await options?.recoverQueuedAutomation?.();
  signal?.throwIfAborted();
  await syncInstalledExtensionsForProjects({
    extensionApiMode: deps.extensionApiMode,
    extensionService: deps.extensionService,
    onLoadFailure: ({ error, sourcePath }) =>
      apiLogger.error(
        { err: error, event: "startup.installed_extension.error", source_path: sourcePath },
        "An installed extension could not be read during startup",
      ),
    onProjectExtensionInstancesPruned: async ({ projectId }) => {
      await refreshProjectSkillsInRepos(deps, projectId);
    },
    projectService: deps.projectService,
  }).catch((error) => {
    signal?.throwIfAborted();
    // A problem with the shared extension folder must not keep projects from starting.
    apiLogger.error(
      { err: error, event: "startup.installed_extensions.error" },
      "Installed extensions could not be synced during startup",
    );
  });
  for (const project of await deps.projectService.list()) {
    signal?.throwIfAborted();
    await syncRepoExtensionsForProjectFolder({
      extensionApiMode: deps.extensionApiMode,
      extensionService: deps.extensionService,
      installedExtensionSourcesService: deps.installedExtensionSourcesService,
      projectId: project.id,
      workspaceService: deps.workspaceService,
    }).catch((error) => {
      // A project removed while startup ran has nothing left to sync.
      if (error instanceof ProjectNotFoundError && error.projectId === project.id) return;
      signal?.throwIfAborted();
      // One project's folder must not keep the remaining projects from starting.
      apiLogger.error(
        { err: error, event: "startup.repo_extensions.error", project_id: project.id },
        "Project extensions could not be synced during startup",
      );
    });
  }
  registerBackgroundTask(reportBlockedFolders(deps, signal), options);
  registerBackgroundTask(
    defaultExtensionPreparation.then(async (installed) => {
      if (signal?.aborted || projectIds.length === 0) return;
      const startupProjects = new Set(projectIds);
      const remainingProjectIds = (await deps.projectService.list())
        .map(({ id }) => id)
        .filter((id) => startupProjects.has(id));
      await adoptExtractedDefaultTools(deps, remainingProjectIds, signal, ["pstdio-terminal"]);
      for (const projectId of remainingProjectIds)
        await recoverProjectWorkspaces(projectId, signal, () =>
          adoptWorkspacesTool(
            deps,
            projectId,
            installed.map(({ targetPath, sourceHash }) => ({ path: targetPath, hash: sourceHash })),
          ),
        );
      await provisionRecoveredWorkspaces(deps, remainingProjectIds, signal);
      for (const projectId of remainingProjectIds) {
        signal?.throwIfAborted();
        if (!(await deps.projectService.get(projectId))) continue;
        await deps.extensionRuntimeCatalog.activate(projectId).catch((error) => {
          if (error instanceof ProjectNotFoundError && error.projectId === projectId) return;
          signal?.throwIfAborted();
          apiLogger.error(
            { err: error, event: "startup.project_activation.error", project_id: projectId },
            "Project extensions could not be activated during startup",
          );
        });
      }
    }),
    options,
  );
};
