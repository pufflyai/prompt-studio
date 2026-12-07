import type { MergeWorkspaceInput as WorkspaceMergeRequest } from "pstdio-api-contracts";
import { apiClient } from "@/features/api-client";
import { getWorkspace } from "./api/get-workspace";

type MergeWorkspaceInput = {
  projectId: string;
  workspaceShorthand: string;
  deleteAfter?: boolean;
  replayCommit?: string;
  cleanupCommit?: string;
};

const defaultDeps = {
  getWorkspace,
  merge: (workspaceId: string, input: WorkspaceMergeRequest) => apiClient().workspaces.merge(workspaceId, input),
  log: console.log,
};

export const mergeWorkspace = async (
  { projectId, workspaceShorthand, deleteAfter, replayCommit, cleanupCommit }: MergeWorkspaceInput,
  deps = defaultDeps,
) => {
  if (cleanupCommit !== undefined) {
    const result = await deps.merge(workspaceShorthand, { cleanupCommit });
    if (result.cleanup.status === "failed") throw new Error(`Workspace cleanup failed: ${result.cleanup.error}`);
    deps.log(`Finished workspace cleanup for ${result.commitSha}.`);
    return;
  }
  if (replayCommit !== undefined) {
    const replay = await deps.merge(workspaceShorthand, { replayCommit });
    if (replay.event.status === "failed") throw new Error(`Merge event replay failed: ${replay.event.error}`);
    deps.log(`Replayed the merge event for ${replay.commitSha}.`);
    return;
  }
  const workspace = await deps.getWorkspace(projectId, workspaceShorthand);
  if (!workspace) throw new Error(`Workspace not found: ${workspaceShorthand}`);

  const result = await deps.merge(workspace.id, { deleteAfter });
  deps.log(`Merged workspace ${workspaceShorthand} as a squash commit (${result.commitSha}).`);
  if (result.cleanup.status === "succeeded") deps.log(`Deleted workspace ${workspaceShorthand}.`);
  if (result.event.status === "failed") {
    deps.log(`Git merged event dispatch failed: ${result.event.error}`);
    if (result.event.replayable !== false)
      deps.log(`To replay the hooks: pst workspaces merge --id ${workspace.id} --replay-commit ${result.commitSha}`);
  }
  if (result.cleanup.status === "failed") {
    deps.log(`To retry cleanup: pst workspaces merge --id ${workspace.id} --cleanup-commit ${result.commitSha}`);
    throw new Error(
      `Workspace cleanup failed: ${result.cleanup.error}. Preserve any remaining workspace changes before removing it.`,
    );
  }
};
