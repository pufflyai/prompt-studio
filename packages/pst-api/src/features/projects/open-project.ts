import { initialWorkspaceSchema } from "pstdio-api-contracts";
import { rootProviderId } from "../workspaces/workspace-provider-service";
import { preparingChosenProjectFolder } from "./chosen-project-folder";
import type { ProjectsRouteDeps } from "./deps";
import { prepareManagedProjectFolder } from "./managed-project-folder";
import { initializeProjectWorkspace, projectWorkspaceNeedsSetup, withFolderCreation } from "./project-folder";
import { pendingFolderSetup } from "./project-folder-setup";

const open = (deps: ProjectsRouteDeps, projectId: string) =>
  withFolderCreation(`project-folder:${projectId}`, async () => {
    let workspace = await deps.workspaceService.getDefault(projectId);
    // An explicit provider binding belongs to its provider, including remote workspaces.
    if (workspace?.provider_id !== rootProviderId && workspace?.provider_id) return workspace;
    if (!workspace?.root_path) {
      const sync = await deps.accountService.projectSyncStatus(projectId);
      if (sync.state !== "local" && !sync.offlineReady)
        throw new Error("Project content has not finished downloading. Retry opening the project after download.");
      if (preparingChosenProjectFolder(projectId))
        throw new Error("The project folder is still being prepared. Retry opening the project.");
      const canonical = await prepareManagedProjectFolder(projectId);
      return withFolderCreation(canonical, async () => {
        const owner = await deps.workspaceService.findByPath(canonical);
        if (owner && (owner.project_id !== projectId || !owner.is_default))
          throw new Error("This folder already belongs to another workspace.");
        workspace = await initializeProjectWorkspace(
          deps,
          projectId,
          { provider_id: rootProviderId, params: { path: canonical } },
          undefined,
          { onlyWhenNeeded: true, backgroundTools: sync.state !== "local" },
        );
        return requireReady(workspace);
      });
    }
    const setup = pendingFolderSetup(deps.workspaceService, workspace.id);
    if (setup) return requireReady(await setup);
    if (projectWorkspaceNeedsSetup(workspace)) {
      const sync = await deps.accountService.projectSyncStatus(projectId);
      workspace = await initializeProjectWorkspace(
        deps,
        projectId,
        initialWorkspaceSchema.parse({
          provider_id: workspace.provider_id,
          params: workspace.provider_params_json,
        }),
        undefined,
        { onlyWhenNeeded: true, backgroundTools: sync.state !== "local" && sync.offlineReady },
      );
    }
    return requireReady(workspace);
  });

const requireReady = (
  workspace: NonNullable<Awaited<ReturnType<ProjectsRouteDeps["workspaceService"]["getDefault"]>>>,
) => {
  if (workspace.setup_error) throw new Error(workspace.setup_error);
  if (workspace.initializing || workspace.provider_state !== "ready")
    throw new Error("The project folder is still being prepared. Retry opening the project.");
  return workspace;
};

export const openProject = (deps: ProjectsRouteDeps, id: string) => {
  const setup = deps.projectService.ongoingSetup(id);
  return deps.projectService.work.run(id, async () => {
    if (!setup) return open(deps, id);
    // Selecting a project acknowledged during creation joins the original setup.
    await setup;
    const workspace = await deps.workspaceService.getDefault(id);
    if (!workspace) throw new Error("Project setup did not create an available workspace.");
    return requireReady(workspace);
  });
};
