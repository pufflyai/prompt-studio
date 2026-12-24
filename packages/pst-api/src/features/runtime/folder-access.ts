import { readdir } from "node:fs/promises";
import type { createWorkspaceService } from "../../services/workspace-service";

/** The operating system refused the read. A missing folder is a different problem. */
export const isAccessDenied = (error: unknown) => {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  // Preparation workers return a plain message when the original error code cannot cross the thread.
  return code === "EPERM" || code === "EACCES" || (typeof message === "string" && /^(?:EPERM|EACCES)\b/.test(message));
};

/**
 * Whether loading an extension failed because its folder is refused. Loaders test for files first, so
 * a refused folder can look like one without a package.json.
 */
export const isFolderDenied = async (folder: string, error: unknown) =>
  isAccessDenied(error) || readdir(folder).then(() => false, isAccessDenied);

type FolderAccessDeps = {
  projectService: { list: () => Promise<Array<{ id: string }>> };
  workspaceService: Pick<ReturnType<typeof createWorkspaceService>, "getDefault">;
};

/**
 * Lists project folders this process may not read. macOS applies the folder permissions of the
 * app that started a process, so a runtime started by a background job can be refused a folder
 * that Prompt Studio itself may open.
 */
export const listBlockedProjectFolders = async (deps: FolderAccessDeps, signal?: AbortSignal) => {
  // A pending macOS permission prompt holds a read open. Shutdown must not wait for the answer.
  const stopped = new Promise<string[]>((resolve) => {
    if (signal?.aborted) resolve([]);
    signal?.addEventListener("abort", () => resolve([]), { once: true });
  });
  return Promise.race([readBlockedProjectFolders(deps), stopped]);
};

const readBlockedProjectFolders = async (deps: FolderAccessDeps) => {
  const workspaces = await Promise.all(
    (await deps.projectService.list()).map(({ id }) => deps.workspaceService.getDefault(id)),
  );
  // Being unreadable marks a workspace as failed, so its state must not exclude it here.
  const folders = new Set(
    workspaces.flatMap((workspace) =>
      workspace?.execution_kind === "local" && workspace.root_path ? [workspace.root_path] : [],
    ),
  );
  const blocked = await Promise.all(
    [...folders].map((folder) =>
      readdir(folder).then(
        () => null,
        (error) => (isAccessDenied(error) ? folder : null),
      ),
    ),
  );
  return blocked.filter((folder) => folder !== null).sort();
};
