import { lstat, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { rootProviderId } from "../workspaces/workspace-provider-service";
import type { ProjectsRouteDeps } from "./deps";
import { cloneGitRemote } from "./git-remote";
import { initializeProjectWorkspace, resolveInitialWorkspace, withFolderCreation } from "./project-folder";

const preparing = new Set<string>();
/** While a chosen folder is prepared, opening the project must not give it a managed folder instead. */
export const preparingChosenProjectFolder = (projectId: string) => preparing.has(projectId);

export const chosenFolderExists = async (path: string) =>
  Boolean(
    await lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    }),
  );
const existingFolder = "This folder already exists. Choose a new folder.";

const attached = async (deps: ProjectsRouteDeps, projectId: string) => {
  const home = await deps.workspaceService.getDefault(projectId);
  return Boolean(home?.root_path || home?.provider_ref_json || home?.provider_operation_id);
};

const attach = (deps: ProjectsRouteDeps, projectId: string, path: string, gitRemote: string | undefined) =>
  withFolderCreation(`project-folder:${projectId}`, () =>
    withFolderCreation(path, async () => {
      if (await attached(deps, projectId)) return;
      if (await chosenFolderExists(path)) throw new Error(existingFolder);
      await mkdir(dirname(path), { recursive: true });
      if (gitRemote)
        await cloneGitRemote(gitRemote, path).catch((error: unknown) => {
          throw new Error(`Cloning ${gitRemote} failed. Check your access to it and retry.`, { cause: error });
        });
      else await mkdir(path);
      const initial = await resolveInitialWorkspace({
        initial_workspace: { provider_id: rootProviderId, params: { path } },
      });
      if (await deps.workspaceService.findByPath(initial.path!))
        throw new Error("This folder already belongs to another workspace.");
      await initializeProjectWorkspace(deps, projectId, initial.initial, undefined, { backgroundTools: true });
    }),
  );

/**
 * Gives a downloaded Cloud project the folder a person chose for it. The project's git remote is cloned there,
 * or the folder starts empty. A project that already has a folder on this device keeps it.
 */
export const prepareChosenProjectFolder = async (deps: ProjectsRouteDeps, projectId: string, path: string) => {
  if (preparing.has(projectId)) throw new Error("This project's folder is already being prepared.");
  preparing.add(projectId);
  try {
    if (await attached(deps, projectId)) return;
    if (await chosenFolderExists(path)) throw new Error(existingFolder);
    const { gitRemote } = await deps.projectInfoService.read(projectId);
    await attach(deps, projectId, path, gitRemote);
  } finally {
    preparing.delete(projectId);
  }
};
