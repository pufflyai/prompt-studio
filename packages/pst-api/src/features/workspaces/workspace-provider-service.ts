import { realpath, stat } from "node:fs/promises";
import type { JsonObject } from "pst-api-contracts/extension-kernel";
import type { WorkspacesRouteDeps } from "./deps";
import { provisionProviderWorkspace } from "./workspace-provider-creation";
import {
  catalogProviderId,
  isBuiltInProviderId,
  remoteReadOnlyCapabilities,
  restoredFolderSetupPending,
  rootProviderId,
  worktreeProviderId,
} from "./workspace-provider-identity";
import { InvalidWorkspaceParamsError, resolveWorkspaceParams } from "./workspace-provider-params";
import type { WorkspaceRecord } from "./workspace-provider-projection";
import { assertWorkspaceShorthand } from "./workspace-shorthand";

export { resolveWorkspaceExecutionTarget } from "./workspace-provider-execution-target";
export { normalizeResult } from "./workspace-provider-result";
export { isBuiltInProviderId, remoteReadOnlyCapabilities, rootProviderId, worktreeProviderId };

export class WorkspaceSourceNotFoundError extends Error {}

export const canonicalFolder = async (path: unknown) => {
  if (typeof path !== "string" || !path.trim()) throw new Error("Select a project folder.");
  const canonical = await realpath(path);
  if (!(await stat(canonical)).isDirectory()) throw new Error("Select an existing directory.");
  return canonical;
};

const requireSuccessfulSetup = (workspace: WorkspaceRecord) => {
  if (workspace.setup_error) {
    throw new Error(`Workspace ${workspace.id} setup failed: ${workspace.setup_error}`);
  }
  return workspace;
};

// Persist the setup intent with the first folder binding so startup can resume after an interruption.
export const pendingBackgroundTools = (previous: Record<string, unknown>) => ({
  backgroundTools: true,
  toolSetupPending: previous.toolSetupPending ?? (previous.backgroundTools ? "retry" : true),
  restrictedDiscoveryPending: true,
});

const existingRoot = (home: WorkspaceRecord | null | undefined, id?: string) => {
  if (id) throw new InvalidWorkspaceParamsError("A root workspace cannot use a caller-chosen ID.");
  if (!home) throw new WorkspaceSourceNotFoundError("The project has no default workspace.");
  return home;
};

export const createProviderBackedWorkspace = async (
  deps: WorkspacesRouteDeps,
  input: {
    id?: string;
    projectId: string;
    shorthandBase?: string;
    name?: string;
    anchors?: WorkspaceRecord["anchors_json"];
    providerId: string;
    params?: JsonObject;
    isDefault?: boolean;
    restoredFolderSetup?: boolean;
    backgroundTools?: boolean;
    standalone?: boolean;
    provision?: (workspace: WorkspaceRecord, projectPath: string) => Promise<WorkspaceRecord>;
    signal?: AbortSignal;
  },
) => {
  input.signal?.throwIfAborted();
  if (input.shorthandBase !== undefined) assertWorkspaceShorthand(input.shorthandBase);
  const providerId = catalogProviderId(input.providerId);
  const params = await resolveWorkspaceParams(deps, input.projectId, providerId, input.params ?? {}, {
    signal: input.signal,
  });
  const home = await deps.workspaceService.getDefault(input.projectId);
  if (providerId === rootProviderId && !input.isDefault) return existingRoot(home, input.id);
  let sourcePath: string | null = null;
  if (providerId === rootProviderId) sourcePath = await canonicalFolder(params.path);
  const storedParams =
    providerId === rootProviderId
      ? {
          ...params,
          // A bound path survives a host restart even if its first file restore never finished.
          ...(input.isDefault && { initialFileRestorePending: true }),
          ...(input.restoredFolderSetup && { [restoredFolderSetupPending]: true }),
          ...(input.backgroundTools && pendingBackgroundTools(home?.provider_params_json ?? {})),
        }
      : params;
  const operationId = crypto.randomUUID();
  const createInput = {
    id: input.id,
    project_id: input.projectId,
    anchors: input.anchors,
    name: input.name,
    provider_id: providerId,
    provider_params_json: storedParams,
    provider_state: "provisioning" as const,
    provider_operation_id: operationId,
    provider_operation_kind: "create" as const,
  };
  const createWorkspace = async () => {
    if (input.isDefault && home && !home.root_path && !home.provider_ref_json) {
      const attached = await deps.workspaceService.attachInitialProvider(home.id, {
        provider_id: providerId,
        provider_params_json: storedParams,
        root_path: sourcePath ?? undefined,
        provider_operation_id: operationId,
      });
      if (!attached) throw new Error("The project already has an initial workspace.");
      return attached;
    }
    if (input.isDefault)
      return deps.workspaceService.ensureDefault({
        ...createInput,
        name: input.name ?? "Project folder",
        root_path: sourcePath ?? undefined,
      });
    if (input.standalone) return deps.workspaceService.createStandalone({ ...createInput, anchors: input.anchors });
    return deps.workspaceService.create({
      ...createInput,
      shorthand_base: input.shorthandBase ?? "",
      anchors: input.anchors,
    });
  };
  input.signal?.throwIfAborted();
  const workspace = await createWorkspace();
  if (isBuiltInProviderId(providerId) && (input.isDefault || input.provision)) {
    await deps.workspaceService.setInitializing(workspace.id, true);
  }
  const updated = await provisionProviderWorkspace(deps, {
    operationId: workspace.provider_operation_id ?? operationId,
    projectId: input.projectId,
    providerId,
    params,
    sourcePath,
    signal: input.signal,
    workspace,
  });
  const projectPath = home?.root_path ?? updated.root_path;
  if (
    input.provision &&
    updated.provider_state === "ready" &&
    updated.execution_kind === "local" &&
    updated.root_path &&
    projectPath
  ) {
    const provisioned = requireSuccessfulSetup(await input.provision(updated, projectPath));
    return provisioned;
  }
  return updated;
};
