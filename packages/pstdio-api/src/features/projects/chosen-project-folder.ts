import { lstat, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { ProjectFolderSource } from "pstdio-api-contracts";
import { RecoveryRestoreError } from "../../services/project-recovery/restore-error";
import { rootProviderId } from "../workspaces/workspace-provider-service";
import type { ProjectsRouteDeps } from "./deps";
import { attachRestored } from "./endpoints/folder-recovery";
import { cloneGitRemote } from "./git-remote";
import { initializeProjectWorkspace, resolveInitialWorkspace, withFolderCreation } from "./project-folder";

type Owner = Awaited<ReturnType<ProjectsRouteDeps["accountService"]["folderRecovery"]>>;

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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const attached = async (deps: ProjectsRouteDeps, projectId: string) => {
  const home = await deps.workspaceService.getDefault(projectId);
  return Boolean(home?.root_path || home?.provider_ref_json || home?.provider_operation_id);
};

/** The newest completed folder copy another device sent to Cloud. */
export const latestFolderCopy = (sources: ProjectFolderSource[]) =>
  sources
    .filter((source) => !source.current && source.completedAt)
    .sort((left, right) => right.completedAt!.localeCompare(left.completedAt!))[0];

// The copy list is a Cloud document of its own; a project can finish downloading before it does.
const waitForCopyList = async (owner: Owner, timeoutMs: number) => {
  const deadline = Date.now() + timeoutMs;
  while (!(await owner.status()).downloaded) {
    if (Date.now() > deadline)
      throw new Error("Cloud has not listed this project's folder copies yet. Retry when the connection is back.");
    await sleep(250);
  }
};

const restore = async (
  deps: ProjectsRouteDeps,
  projectId: string,
  owner: Owner,
  copy: ProjectFolderSource,
  path: string,
) => {
  await mkdir(dirname(path), { recursive: true });
  const ref = { deviceId: copy.deviceId, sourceId: copy.sourceId, path };
  // Another download or restore of this project's copies can be running; wait for it instead of failing.
  for (let attempt = 0; ; attempt++) {
    try {
      await owner.restore(ref, attachRestored(deps, projectId));
      break;
    } catch (error) {
      if (!(error instanceof RecoveryRestoreError && error.code === "busy") || attempt >= 600) throw error;
      await sleep(1000);
      // The running operation may have been a restore that gave the project its folder.
      if (await attached(deps, projectId)) return;
    }
  }
  for (;;) {
    const { restore: progress } = await owner.folder();
    if (progress.state === "complete") return;
    if (progress.state !== "running") throw restoreFailure(progress.error);
    await sleep(500);
  }
};

// Shown in the Cloud project dialog, so it names what happened without API or CLI instructions.
const restoreFailure = (error: { code: string; message: string } | null) => {
  if (error?.code === "destination_exists" || error?.code === "destination_created") return new Error(existingFolder);
  const restored = error?.message.match(/^The folder was restored at (.+?), but it could not become/);
  if (restored)
    return new Error(`The folder copy was restored at ${restored[1]}, but it could not become the project's folder.`);
  return new Error(`The folder copy could not be restored: ${error?.message ?? "it did not finish."}`);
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
      await initializeProjectWorkspace(deps, projectId, initial.initial);
    }),
  );

/**
 * Gives a downloaded Cloud project the folder a person chose for it. Another device's folder copy is restored
 * there; otherwise the project's git remote is cloned there, or the folder starts empty. A project that already
 * has a folder on this device keeps it.
 */
export const prepareChosenProjectFolder = async (
  deps: ProjectsRouteDeps,
  projectId: string,
  path: string,
  options: { copyListTimeoutMs?: number } = {},
) => {
  if (preparing.has(projectId)) throw new Error("This project's folder is already being prepared.");
  preparing.add(projectId);
  try {
    if (await attached(deps, projectId)) return;
    if (await chosenFolderExists(path)) throw new Error(existingFolder);
    const owner = await deps.accountService.folderRecovery(projectId);
    await waitForCopyList(owner, options.copyListTimeoutMs ?? 60_000);
    const copy = latestFolderCopy(await owner.sources());
    if (copy) return await restore(deps, projectId, owner, copy, path);
    const { gitRemote } = await deps.projectInfoService.read(projectId);
    await attach(deps, projectId, path, gitRemote);
  } finally {
    preparing.delete(projectId);
  }
};
