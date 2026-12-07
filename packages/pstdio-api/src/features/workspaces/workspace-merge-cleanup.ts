import { lstatSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { GitError, git, gitBytes } from "pstdio-wt";
import { cancelWorkspaceSessions } from "./cancel-workspace-sessions";
import type { WorkspacesRouteDeps } from "./deps";
import { isGeneratedWorkspaceConfig, isGeneratedWorkspaceGitignore } from "./workspace-config";
import { canonicalWorkspacePath, managedWorkspacesRoot } from "./workspace-directory-paths";
import { workspaceMergeOnTarget } from "./workspace-merge-git";
import type { WorkspaceMergeSnapshot } from "./workspace-merge-receipts";
import {
  isMergeCleanupPending,
  mergeCleanupPendingCode,
  providerError,
  type WorkspaceRecord,
} from "./workspace-provider-projection";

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

const hasIntactCheckout = async (root: string, branchRef: string, verifyFiles: boolean) => {
  try {
    const [top, ref, deleted] = await Promise.all([
      git(root, ["rev-parse", "--show-toplevel"]),
      git(root, ["symbolic-ref", "-q", "HEAD"]),
      verifyFiles ? git(root, ["diff", "--name-only", "--diff-filter=D", "HEAD"]) : Promise.resolve(""),
    ]);
    return ref === branchRef && !deleted && (await canonicalWorkspacePath(top)) === root;
  } catch {
    return false;
  }
};

const restoreIntactCheckout = async (
  deps: WorkspacesRouteDeps,
  workspace: WorkspaceRecord,
  root: string,
  branchRef: string,
  verifyFiles: boolean,
) => {
  if (!(await hasIntactCheckout(root, branchRef, verifyFiles))) return;
  await deps.workspaceService.updateProviderProjection(workspace.id, {
    provider_state: "ready",
    provider_error_json: isMergeCleanupPending(workspace) ? null : workspace.provider_error_json,
  });
};

export const removeMergedWorktree = async (
  deps: WorkspacesRouteDeps,
  current: WorkspaceRecord,
  merged: {
    workspace: WorkspaceMergeSnapshot;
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
  const pending = isMergeCleanupPending(current);
  const cleanupCode = mergeCleanupPendingCode(merged.commitSha);
  if (pending && current.provider_error_json?.code !== cleanupCode)
    throw new Error("A different recorded merge owns the pending cleanup.");
  const expectedBranch = `workspace/${workspace.workspace_shorthand}`;
  const ownedPath = join(await canonicalWorkspacePath(managedWorkspacesRoot()), current.id);
  if (
    current.provider_operation_id ||
    (current.provider_state !== "ready" && !pending) ||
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
    if (await git(ownedPath, ["status", "--porcelain", "--untracked-files=all"]))
      throw new Error("The workspace has uncommitted changes.");
    if (
      (await git(ownedPath, ["symbolic-ref", "-q", "HEAD"]).catch(() => undefined)) !== branchRef ||
      (await git(repo, ["rev-parse", "--verify", branchRef])) !== sourceSha
    )
      throw new Error("The workspace branch changed after the merge.");
    const projectDir = (await deps.workspaceService.getDefault(current.project_id))?.root_path;
    const metadata = join(relative(ownedPath, rootPath), ".pstdio").replaceAll("\\", "/");
    const generated = [
      (await isGeneratedWorkspaceConfig(rootPath, projectDir, current.id, current.project_id)) &&
        `${metadata}/config.json`,
      (await isGeneratedWorkspaceGitignore(rootPath)) && `${metadata}/.gitignore`,
    ];
    if (await hasHiddenTrackedFiles(ownedPath))
      throw new Error("Git hides tracked workspace files from change detection.");
    const ignored = (await gitBytes(ownedPath, ["ls-files", "-z", "--others", "--ignored", "--exclude-standard"]))
      .toString()
      .split("\0")
      .filter(Boolean);
    if (ignored.some((path) => !generated.includes(path))) throw new Error("The workspace has ignored files.");
  };
  const removeWorktree = () => git(repo, ["-c", "status.showUntrackedFiles=all", "worktree", "remove", ownedPath]);
  if (!(await workspaceMergeOnTarget(repo, merged)))
    throw new Error("The squash commit is no longer on the target branch.");
  if (pending && !lstatSync(ownedPath, { throwIfNoEntry: false })) {
    const registered = (await gitBytes(repo, ["worktree", "list", "--porcelain", "-z"])).toString().split("\0");
    if (registered.includes(`worktree ${ownedPath}`)) {
      if (lstatSync(ownedPath, { throwIfNoEntry: false })) throw new Error("The checkout reappeared during cleanup.");
      await removeWorktree();
    }
    return true;
  }
  await checkWorkspace();
  await cancelWorkspaceSessions(deps, workspace.id);
  if (!pending) {
    // Prevent normal provider reconciliation from recreating a checkout if
    // this operation stops after Git removes it but before archive completes.
    const marked = await deps.workspaceService.updateProviderProjection(current.id, {
      provider_state: "failed",
      provider_error_json: providerError({
        code: cleanupCode,
        message: `Retry guarded cleanup for merge commit ${merged.commitSha}.`,
        retryable: false,
      }),
    });
    if (!marked) throw new Error("Could not record pending workspace merge cleanup.");
  }
  let removalStarted = false;
  try {
    if (!(await workspaceMergeOnTarget(repo, merged)))
      throw new Error("The squash commit is no longer on the target branch.");
    // Scan after the other callbacks. Git checks tracked and untracked
    // changes again as part of its non-forced removal.
    await checkWorkspace();
    removalStarted = true;
    await removeWorktree();
  } catch (error) {
    await restoreIntactCheckout(deps, current, ownedPath, branchRef, pending || removalStarted);
    throw error;
  }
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
  const checkedOut = async () =>
    (await git(repo, ["worktree", "list", "--porcelain"])).split("\n").includes(`branch ${branchRef}`);
  const present = await git(repo, ["show-ref", "--verify", "--quiet", branchRef]).then(
    () => true,
    (error: unknown) => {
      if (error instanceof GitError && error.exitCode === 1) return false;
      throw error;
    },
  );
  if (await checkedOut()) {
    if (!present)
      throw new Error(
        "Another checkout points to the missing source branch. Reconcile it using the recorded source SHA.",
      );
    throw new Error("The workspace branch is checked out in another folder.");
  }
  if (!present) return;
  const targetTip = await git(repo, ["rev-parse", "--verify", merged.targetRef]);
  if (!(await workspaceMergeOnTarget(repo, { ...merged, targetRef: targetTip })))
    throw new Error("The squash commit is no longer on the target branch.");
  await git(repo, ["update-ref", "--no-deref", "--stdin"], {
    stdin: `verify ${merged.targetRef} ${targetTip}\ndelete ${branchRef} ${sourceSha}\n`,
  });
  // Git can switch another checkout to the branch while the ref transaction
  // is prepared. Restore only a still-missing ref if that checkout adopted it.
  if (await checkedOut()) {
    await git(repo, ["update-ref", "--no-deref", "--stdin"], { stdin: `create ${branchRef} ${sourceSha}\n` });
    throw new Error("The workspace branch was checked out in another folder during cleanup.");
  }
};
