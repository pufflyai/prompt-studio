import { join, relative } from "node:path";
import { git, gitBytes } from "pstdio-wt";
import { cancelWorkspaceSessions } from "./cancel-workspace-sessions";
import type { WorkspacesRouteDeps } from "./deps";
import { isGeneratedWorkspaceConfig } from "./workspace-config";
import { canonicalWorkspacePath, managedWorkspacesRoot } from "./workspace-directory-paths";
import { workspaceMergeOnTarget } from "./workspace-merge-git";
import type { WorkspaceRecord } from "./workspace-provider-projection";

export const removeMergedWorktree = async (
  deps: WorkspacesRouteDeps,
  current: WorkspaceRecord,
  merged: {
    workspace: WorkspaceRecord;
    repo: string;
    branch: string;
    worktreePath: string;
    sourceSha: string;
    commitSha: string;
    targetRef: string;
  },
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
    !current.root_path ||
    current.root_path !== workspace.root_path ||
    current.provider_ref_json?.data.worktreeRoot !== worktreePath ||
    (await canonicalWorkspacePath(worktreePath)) !== ownedPath ||
    ![expectedBranch, `${expectedBranch}-${current.id}`].includes(branch)
  ) {
    throw new Error("The workspace backing changed after the merge.");
  }

  const rootPath = current.root_path;
  const checkWorkspace = async () => {
    if (await git(ownedPath, ["status", "--porcelain"])) throw new Error("The workspace has uncommitted changes.");
    const ignored = (
      await gitBytes(ownedPath, ["ls-files", "-z", "--others", "--ignored", "--exclude-standard"])
    ).toString();
    if (ignored) {
      const expected = join(relative(ownedPath, rootPath), ".pstdio", "config.json").replaceAll("\\", "/");
      const projectDir = (await deps.workspaceService.getDefault(current.project_id))?.root_path;
      if (
        ignored !== `${expected}\0` ||
        !(await isGeneratedWorkspaceConfig(rootPath, projectDir, current.id, current.project_id))
      )
        throw new Error("The workspace has ignored files.");
    }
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
  if (!(await workspaceMergeOnTarget(repo, merged)))
    throw new Error("The squash commit is no longer on the target branch.");
  await git(repo, ["worktree", "remove", ownedPath]);
  const checkouts = await git(repo, ["worktree", "list", "--porcelain"]);
  if (checkouts.split("\n").includes(`branch ${branchRef}`)) {
    throw new Error("The workspace branch is checked out in another folder.");
  }
  const targetTip = await git(repo, ["rev-parse", "--verify", merged.targetRef]);
  if (!(await workspaceMergeOnTarget(repo, { ...merged, targetRef: targetTip })))
    throw new Error("The squash commit is no longer on the target branch.");
  await git(repo, ["update-ref", "--no-deref", "--stdin"], {
    stdin: `verify ${merged.targetRef} ${targetTip}\ndelete ${branchRef} ${sourceSha}\n`,
  });
  return true;
};
