import { lstatSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { git, gitBytes } from "pstdio-wt";
import { cancelWorkspaceSessions } from "./cancel-workspace-sessions";
import type { WorkspacesRouteDeps } from "./deps";
import { isGeneratedWorkspaceConfig } from "./workspace-config";
import { canonicalWorkspacePath, managedWorkspacesRoot } from "./workspace-directory-paths";
import { workspaceMergeOnTarget } from "./workspace-merge-git";
import type { WorkspaceRecord } from "./workspace-provider-projection";

const hasHiddenTrackedFiles = async (root: string) => {
  const paths = await gitBytes(root, ["ls-files", "-v", "-z"]);
  const prefix = Buffer.from(`${root}${sep}`);
  return paths
    .toString("latin1")
    .split("\0")
    .some((entry) => {
      if (!/^[a-zS] /.test(entry)) return false;
      const fullPath = Buffer.concat([prefix, Buffer.from(entry.slice(2), "latin1")]);
      return lstatSync(fullPath, { throwIfNoEntry: false }) !== undefined;
    });
};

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
    if (
      (await git(ownedPath, ["symbolic-ref", "-q", "HEAD"]).catch(() => undefined)) !== branchRef ||
      (await git(repo, ["rev-parse", "--verify", branchRef])) !== sourceSha
    )
      throw new Error("The workspace branch changed after the merge.");
    const expected = join(relative(ownedPath, rootPath), ".pstdio", "config.json").replaceAll("\\", "/");
    const projectDir = (await deps.workspaceService.getDefault(current.project_id))?.root_path;
    const generated = await isGeneratedWorkspaceConfig(rootPath, projectDir, current.id, current.project_id);
    if (await hasHiddenTrackedFiles(ownedPath))
      throw new Error("Git hides tracked workspace files from change detection.");
    const ignored = (
      await gitBytes(ownedPath, ["ls-files", "-z", "--others", "--ignored", "--exclude-standard"])
    ).toString();
    if (ignored && (ignored !== `${expected}\0` || !generated)) throw new Error("The workspace has ignored files.");
  };
  await checkWorkspace();
  await cancelWorkspaceSessions(deps, workspace.id);
  if (!(await workspaceMergeOnTarget(repo, merged)))
    throw new Error("The squash commit is no longer on the target branch.");

  // Check ignored work after the other cleanup operations. Git checks tracked
  // and untracked changes again as part of its non-forced removal.
  await checkWorkspace();
  await git(repo, ["worktree", "remove", ownedPath]);
  return true;
};

export const removeMergedBranch = async (merged: {
  repo: string;
  branch: string;
  sourceSha: string;
  commitSha: string;
  targetRef: string;
}) => {
  const { repo, branch, sourceSha } = merged;
  const branchRef = `refs/heads/${branch}`;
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
};
