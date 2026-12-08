import type { InvocationScope } from "pstdio-extensions";
import { createProcessApi, hostStartedGrants } from "../extensions/extension-process-api";
import type { ProcessEnvironmentSource } from "../extensions/process-environment/permissions";
import type { WorkspacesRouteDeps } from "./deps";
import { createWorkspaceProviderDirectory } from "./workspace-provider-directory";

type ProviderProcessInput = {
  projectId: string;
  providerId: string;
  extensionId: string;
  workspaceId?: string;
  installedSource?: ProcessEnvironmentSource;
  processEnvironment?: Record<string, string>;
};

const ownedWorkspace = async (deps: WorkspacesRouteDeps, input: ProviderProcessInput) => {
  if (!input.workspaceId) return null;
  const workspace = await deps.workspaceService.get(input.workspaceId);
  if (
    !workspace ||
    workspace.deleted_at ||
    workspace.project_id !== input.projectId ||
    workspace.provider_id !== input.providerId
  )
    throw new Error("Workspace provider does not own this workspace.");
  return workspace;
};

export const createWorkspaceProviderProcess = (
  deps: WorkspacesRouteDeps,
  input: ProviderProcessInput,
  scope?: InvocationScope,
) =>
  createProcessApi({
    extensionId: input.extensionId,
    defaultEnvironment: input.processEnvironment,
    ...hostStartedGrants(deps.extensionProcessEnvironment, input.projectId, input.installedSource),
    scope,
    resolveCwd: async (process) => {
      scope?.signal.throwIfAborted();
      // Preserve the selected local cwd once ready. Preparation and cleanup must
      // also work while the provider target has no usable execution directory.
      const workspace = await ownedWorkspace(deps, input);
      if (process.cwd) return process.cwd;
      if (workspace?.execution_kind === "local" && workspace.provider_state === "ready" && workspace.root_path)
        return workspace.root_path;
      const home = await deps.workspaceService.getDefault(input.projectId);
      if (home?.execution_kind === "local" && home.root_path) return home.root_path;
      if (input.workspaceId)
        return (
          await createWorkspaceProviderDirectory(
            deps,
            {
              ...input,
              workspaceId: input.workspaceId,
            },
            scope,
          )()
        ).path;
      throw new Error("Workspace provider has no local process directory.");
    },
  });
