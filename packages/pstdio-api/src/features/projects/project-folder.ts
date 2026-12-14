import { basename } from "node:path";
import type { CreateProjectInput, ExtensionSetupWarning } from "pstdio-api-contracts";
import { apiLogger } from "../../lib/logger";
import { traceSetupPhase } from "../../lib/setup-phase";
import {
  installRepoDefaultExtensions,
  registerInstalledExtensionSources,
  resolveDefaultExtensionsConfig,
} from "../extensions/default-extensions";
import { syncRepoExtensionsForProject } from "../extensions/repo-extensions";
import { inProjectWorkspaceQueue, runWorkspaceProvisioning } from "../workspaces/provision-coordinator";
import { ensureWorkspaceConfig } from "../workspaces/workspace-config";
import { PROVIDER_READY_TIMEOUT_MS } from "../workspaces/workspace-provider-creation";
import { hasPendingRestoredFolderSetup, restoredFolderSetupPending } from "../workspaces/workspace-provider-identity";
import { reconcileProviderWorkspaces } from "../workspaces/workspace-provider-reconciliation";
import {
  canonicalFolder,
  createProviderBackedWorkspace,
  isBuiltInProviderId,
  rootProviderId,
} from "../workspaces/workspace-provider-service";
import type { ProjectsRouteDeps } from "./deps";
import { restoreProjectArtifacts } from "./project-artifacts";
import { publishedChoices, retryProjectExtensions, setupProjectExtensions } from "./project-extension-setup";

const creations = new Map<string, Promise<unknown>>();
export const withFolderCreation = async <T>(path: string | null, create: () => Promise<T>) => {
  if (!path) return create();
  const previous = creations.get(path) ?? Promise.resolve();
  const pending = previous.catch(() => undefined).then(create);
  creations.set(path, pending);
  try {
    return await pending;
  } finally {
    if (creations.get(path) === pending) creations.delete(path);
  }
};

export const resolveInitialWorkspace = async (input: CreateProjectInput) => {
  const local = input.initial_workspace.provider_id === rootProviderId;
  const path = local ? await canonicalFolder(input.initial_workspace.params.path) : null;
  const name = input.name ?? (path ? basename(path) || "Project" : "Project");
  return {
    path,
    name,
    initial: {
      ...input.initial_workspace,
      params: path ? { ...input.initial_workspace.params, path } : input.initial_workspace.params,
    },
  };
};

const extensionSetupError = async (setup?: () => Promise<ExtensionSetupWarning[]>) => {
  try {
    const warnings = await setup?.();
    return warnings?.map((warning) => `${warning.extension}: ${warning.message}`).join("\n") || null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

type ProjectWorkspace = NonNullable<Awaited<ReturnType<ProjectsRouteDeps["workspaceService"]["getDefault"]>>>;

export const projectWorkspaceNeedsSetup = (
  workspace: Pick<
    ProjectWorkspace,
    "initializing" | "setup_error" | "provider_state" | "provider_id" | "provider_params_json"
  >,
) =>
  workspace.initializing ||
  Boolean(workspace.setup_error) ||
  workspace.provider_state !== "ready" ||
  hasPendingRestoredFolderSetup(workspace);

const isPreparedProjectWorkspace = (workspace: ProjectWorkspace) =>
  Boolean(workspace.root_path || workspace.provider_ref_json) && !projectWorkspaceNeedsSetup(workspace);

interface WorkspaceSetupOptions {
  /** The folder came from a recovered copy: its own `.pstdio/extensions` stay disabled until a person enables them. */
  restored?: boolean;
  onlyWhenNeeded?: boolean;
  /** A recovered copy opens once the host has claimed its folder. Defaults install independently of workspace maintenance. */
  backgroundTools?: boolean;
  onSetupAvailable?: () => void;
}

const configureProjectTools = async (
  deps: ProjectsRouteDeps,
  projectId: string,
  workspace: ProjectWorkspace,
  rootPath: string,
  setupExtensions: (() => Promise<ExtensionSetupWarning[]>) | undefined,
  options: WorkspaceSetupOptions,
) => {
  const context = { project_id: projectId, workspace_id: workspace.id };
  await traceSetupPhase("project.extensions", context, async () => {
    const setupError = await extensionSetupError(setupExtensions);
    if (setupError) throw new Error(setupError);
  });
  const defaults = await traceSetupPhase("project.defaults", context, () =>
    resolveDefaultExtensionsConfig(process.env),
  );
  const defaultsByName = new Map<string, string>();
  await traceSetupPhase("project.repo_extensions", context, () =>
    installRepoDefaultExtensions({
      defaultExtensions: defaults.defaultExtensions,
      repoPath: rootPath,
      releaseRef: deps.extensionUpgradeService?.releaseRef,
      registerInstalledSources: async (installed) => {
        await registerInstalledExtensionSources(deps.extensionService, installed);
        for (const source of installed) defaultsByName.set(source.installName, source.metadata.id);
      },
    }),
  );
  // Repo defaults are installed after the user defaults. Respect shared choices before importing either copy.
  const restricted = options.restored || options.backgroundTools;
  if (restricted && defaultsByName.size) {
    const choices = await publishedChoices(deps, projectId, [...defaultsByName.values()]);
    for (const [name, id] of defaultsByName) if (choices.has(id)) defaultsByName.delete(name);
  }
  await traceSetupPhase("project.repo_sync", context, () =>
    syncRepoExtensionsForProject({
      extensionService: deps.extensionService,
      installedExtensionSourcesService: deps.installedExtensionSourcesService,
      projectId,
      repoPath: rootPath,
      // Only defaults this host just installed are trusted in a restored folder.
      enable: restricted ? (name) => defaultsByName.has(name) : undefined,
    }),
  );
  if (
    hasPendingRestoredFolderSetup(workspace) ||
    workspace.provider_params_json.restrictedDiscoveryPending ||
    workspace.provider_params_json.toolSetupError ||
    workspace.provider_params_json.toolProvisionError
  ) {
    const {
      [restoredFolderSetupPending]: _pending,
      restrictedDiscoveryPending: _discovery,
      toolSetupError: _error,
      toolProvisionError: _provision,
      ...params
    } = workspace.provider_params_json;
    await deps.workspaceService.updateProviderProjection(workspace.id, { provider_params_json: params });
  }
  deps.extensionRuntimeCatalog.invalidate({ projectId, reason: "runtime_refresh" });
  options.onSetupAvailable?.();
  await traceSetupPhase("project.files", context, () => restoreProjectArtifacts(deps, projectId, workspace.id));
  const provisioned = await traceSetupPhase("project.provision", context, () =>
    runWorkspaceProvisioning(deps, { projectId, workspace, repoPath: rootPath, background: options.backgroundTools }),
  );
  await deps.extensionRuntimeCatalog.activate(projectId);
  return provisioned;
};

const recordSetupError = async (deps: ProjectsRouteDeps, workspace: ProjectWorkspace, error: unknown) =>
  (await deps.workspaceService.setSetupError(workspace.id, error instanceof Error ? error.message : String(error))) ??
  workspace;

const toolJobs = new WeakMap<ProjectsRouteDeps["workspaceService"], Map<string, Promise<void>>>();
export const pendingProjectTools = (deps: ProjectsRouteDeps, workspaceId: string) =>
  toolJobs.get(deps.workspaceService)?.get(workspaceId);

const startProjectTools = (
  deps: ProjectsRouteDeps,
  projectId: string,
  ready: ProjectWorkspace,
  setupExtensions: (() => Promise<ExtensionSetupWarning[]>) | undefined,
  options: WorkspaceSetupOptions,
) => {
  const jobs = toolJobs.get(deps.workspaceService) ?? new Map<string, Promise<void>>();
  toolJobs.set(deps.workspaceService, jobs);
  if (jobs.has(ready.id)) return;
  const currentFolder = async () => {
    const home = await deps.workspaceService.getDefault(projectId);
    return home?.id === ready.id && home.root_path === ready.root_path && !home.deleted_at ? home : null;
  };
  const prepare = async (signal: AbortSignal) => {
    // Choice changes can await workspace provisioning. Never hold the workspace queue while installing defaults.
    const error = await extensionSetupError(setupExtensions);
    if (signal.aborted) return;
    await inProjectWorkspaceQueue(deps, projectId, async () => {
      const current = await currentFolder();
      if (!current?.root_path) return;
      const rootPath = current.root_path;
      const failure =
        error ??
        (await extensionSetupError(async () => {
          await configureProjectTools(deps, projectId, current, rootPath, undefined, options);
          return [];
        }));
      const updated = await currentFolder();
      if (!updated) return;
      const {
        toolSetupPending: _pending,
        [restoredFolderSetupPending]: _restored,
        ...params
      } = updated.provider_params_json;
      await deps.workspaceService.updateProviderProjection(updated.id, {
        provider_params_json: failure ? { ...params, toolSetupError: failure } : params,
      });
    });
  };
  const setup = deps.projectService.trackSetup(() => deps.projectService.work.run(projectId, prepare));
  if (!setup) return;
  jobs.set(
    ready.id,
    setup
      .catch((error: unknown) => {
        apiLogger.warn({ error, projectId, workspaceId: ready.id }, "Cloud project tool setup could not finish");
      })
      .finally(() => jobs.delete(ready.id)),
  );
};

const initializeLocalProjectWorkspace = async (
  deps: ProjectsRouteDeps,
  projectId: string,
  workspace: ProjectWorkspace,
  rootPath: string,
  setupExtensions?: () => Promise<ExtensionSetupWarning[]>,
  options: WorkspaceSetupOptions = {},
) => {
  if (options.backgroundTools && pendingProjectTools(deps, workspace.id)) return workspace;
  await deps.workspaceService.setInitializing(workspace.id, true);
  try {
    if (options.backgroundTools) {
      const pending =
        workspace.provider_params_json.toolSetupPending ??
        (workspace.provider_params_json.backgroundTools ? "retry" : true);
      await deps.workspaceService.updateProviderProjection(workspace.id, {
        provider_params_json: {
          ...workspace.provider_params_json,
          backgroundTools: true,
          toolSetupPending: pending,
          restrictedDiscoveryPending: true,
        },
      });
    }
    await traceSetupPhase("project.config", { project_id: projectId, workspace_id: workspace.id }, () =>
      ensureWorkspaceConfig(rootPath, rootPath, workspace.id, projectId, deps, { restored: options.restored }),
    );
    if (!options.backgroundTools)
      return await configureProjectTools(deps, projectId, workspace, rootPath, setupExtensions, options);

    const ready = (await deps.workspaceService.setSetupError(workspace.id, null)) ?? workspace;
    startProjectTools(deps, projectId, ready, setupExtensions, options);
    return ready;
  } catch (error) {
    return recordSetupError(deps, workspace, error);
  }
};

// A downloaded project can get its first folder via Open, Choose Folder or an environment binding.
// Set up this device's defaults only once, after the folder is usable.
const pendingCloudSetup = (home: ProjectWorkspace) =>
  home.provider_id === rootProviderId &&
  home.provider_params_json.backgroundTools === true &&
  Boolean(home.provider_params_json.toolSetupPending);

const cloudToolSetup = async (
  deps: ProjectsRouteDeps,
  projectId: string,
  initial: CreateProjectInput["initial_workspace"],
  existing: ProjectWorkspace | null | undefined,
  options: WorkspaceSetupOptions,
  setup?: () => Promise<ExtensionSetupWarning[]>,
) => {
  if (initial.provider_id !== rootProviderId || !existing) return;
  const resume = pendingCloudSetup(existing);
  if (!resume) {
    if (setup || existing.root_path || existing.provider_ref_json) return;
    if (!(options.backgroundTools ?? (await deps.accountService.projectSyncStatus(projectId)).state !== "local"))
      return;
  }
  return {
    setup:
      existing.provider_params_json.toolSetupPending === "retry"
        ? () => retryProjectExtensions(deps, projectId, true)
        : () => setupProjectExtensions(deps, projectId, true, new Set(), true),
    options: { ...options, backgroundTools: true },
  };
};

const providerOperation = (workspace: ProjectWorkspace | null | undefined) =>
  workspace &&
  !isBuiltInProviderId(workspace.provider_id) &&
  (workspace.provider_ref_json || workspace.provider_operation_id);

const initializeWorkspace = async (
  deps: ProjectsRouteDeps,
  projectId: string,
  initial: CreateProjectInput["initial_workspace"],
  setupExtensions?: () => Promise<ExtensionSetupWarning[]>,
  options: WorkspaceSetupOptions = {},
) => {
  let existing = await deps.workspaceService.getDefault(projectId);
  // An earlier request may have finished setup while this request waited for the project queue.
  if (options.onlyWhenNeeded && existing?.provider_id === initial.provider_id && isPreparedProjectWorkspace(existing))
    return existing;

  const tools = await cloudToolSetup(deps, projectId, initial, existing, options, setupExtensions);
  if (tools) {
    setupExtensions = tools.setup;
    options = tools.options;
  }
  const restored =
    initial.provider_id === rootProviderId && (options.restored || hasPendingRestoredFolderSetup(existing));
  const { [restoredFolderSetupPending]: _pending, ...providerParams } = initial.params;
  const remoteSetupError = initial.provider_id !== rootProviderId ? await extensionSetupError(setupExtensions) : null;
  const hasProviderOperation = providerOperation(existing);
  if (existing && hasProviderOperation && !remoteSetupError) {
    await reconcileProviderWorkspaces(deps, projectId, {
      workspaceId: existing.id,
      retryUntilReadyMs: PROVIDER_READY_TIMEOUT_MS,
    });
    existing = await deps.workspaceService.getDefault(projectId);
  }
  const needsFolderRetry = existing?.provider_id === rootProviderId && existing.provider_state !== "ready";
  const workspace =
    existing && (existing.root_path || existing.provider_ref_json || hasProviderOperation) && !needsFolderRetry
      ? existing
      : await traceSetupPhase("project.workspace", { project_id: projectId }, () =>
          createProviderBackedWorkspace(deps, {
            projectId,
            providerId: initial.provider_id,
            params: restored ? providerParams : initial.params,
            isDefault: true,
            restoredFolderSetup: restored,
            name: "Project folder",
          }),
        );
  if (remoteSetupError) return (await deps.workspaceService.setSetupError(workspace.id, remoteSetupError)) ?? workspace;
  if (workspace.execution_kind === "remote") {
    await deps.extensionRuntimeCatalog.activate(projectId);
    return (await deps.workspaceService.setSetupError(workspace.id, null)) ?? workspace;
  }
  if (workspace.provider_state !== "ready" || workspace.execution_kind !== "local" || !workspace.root_path)
    return workspace;
  return initializeLocalProjectWorkspace(
    deps,
    projectId,
    workspace,
    workspace.root_path,
    initial.provider_id === rootProviderId ? setupExtensions : undefined,
    { ...options, restored },
  );
};

export const initializeProjectWorkspace = (
  deps: ProjectsRouteDeps,
  projectId: string,
  initial: CreateProjectInput["initial_workspace"],
  setupExtensions?: () => Promise<ExtensionSetupWarning[]>,
  options: WorkspaceSetupOptions = {},
) => {
  const initialize = () => initializeWorkspace(deps, projectId, initial, setupExtensions, options);
  return initial.provider_id === rootProviderId ? inProjectWorkspaceQueue(deps, projectId, initialize) : initialize();
};

export const resumeRestoredFolderSetup = (deps: ProjectsRouteDeps, projectId: string) =>
  inProjectWorkspaceQueue(deps, projectId, async () => {
    const home = await deps.workspaceService.getDefault(projectId);
    if (!home || !(hasPendingRestoredFolderSetup(home) || pendingCloudSetup(home))) return;
    const path = home.provider_params_json.path;
    if (typeof path !== "string") return;
    return initializeWorkspace(deps, projectId, { provider_id: rootProviderId, params: { path } });
  });
