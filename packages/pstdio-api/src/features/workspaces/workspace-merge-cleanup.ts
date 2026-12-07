import { join } from "node:path";
import { git } from "pstdio-wt";
import { cancelWorkspaceSessions } from "./cancel-workspace-sessions";
import type { WorkspacesRouteDeps } from "./deps";
import { canonicalWorkspacePath, managedWorkspacesRoot } from "./workspace-directory-paths";
import type { WorkspaceRecord } from "./workspace-provider-projection";

export const removeMergedWorktree = async (
  deps: WorkspacesRouteDeps,
  current: WorkspaceRecord,
  merged: { workspace: WorkspaceRecord; repo: string; branch: string; worktreePath: string; sourceSha: string },
) => {
  const { workspace, repo, branch, worktreePath, sourceSha } = merged;
  const branchRef = `refs/heads/${branch}`;
  const expectedBranch = `workspace/${workspace.workspace_shorthand}`;
  const ownedPath = join(await canonicalWorkspacePath(managedWorkspacesRoot()), current.id);
  if (
    current.provider_operation_id ||
    current.provider_state !== "ready" ||
    current.provider_id !== workspace.provider_id ||
    current.branch !== branch ||
    current.root_path !== workspace.root_path ||
    current.provider_ref_json?.data.worktreeRoot !== worktreePath ||
    (await canonicalWorkspacePath(worktreePath)) !== ownedPath ||
    ![expectedBranch, `${expectedBranch}-${current.id}`].includes(branch)
  ) {
    throw new Error("The workspace backing changed after the merge.");
  }

  const checkWorkspace = async () => {
    if (await git(ownedPath, ["status", "--porcelain"])) throw new Error("The workspace has uncommitted changes.");
    if (
      (await git(ownedPath, ["symbolic-ref", "-q", "HEAD"]).catch(() => undefined)) !== branchRef ||
      (await git(repo, ["rev-parse", "--verify", branchRef])) !== sourceSha
    )
      throw new Error("The workspace branch changed after the merge.");
  };
  await checkWorkspace();
  await cancelWorkspaceSessions(deps, workspace.id);
  await checkWorkspace();

  // Git refuses to remove a worktree with changes. Never persist an ordinary
  // provider delete intent because its recovery is allowed to force removal.
  await git(repo, ["worktree", "remove", ownedPath]);
  const checkouts = await git(repo, ["worktree", "list", "--porcelain", "-z"]);
  if (checkouts.split("\0").includes(`branch ${branchRef}`)) {
    throw new Error("The workspace branch is checked out in another folder.");
  }
  await git(repo, ["update-ref", "--no-deref", "-d", branchRef, sourceSha]);
  return true;
};
