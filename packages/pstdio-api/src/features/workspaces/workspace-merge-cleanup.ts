import { lstatSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { WorkspaceProviderMergedCheckoutInput, WorkspaceProviderRef } from "pstdio-api-contracts/extension-kernel";
import { git, gitBytes } from "pstdio-wt";
import { cancelWorkspaceSessions } from "./cancel-workspace-sessions";
import type { WorkspacesRouteDeps } from "./deps";
import { releaseWorkspaceAttachments } from "./workspace-attachments-api";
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
import { findWorkspaceProvider, runWorkspaceProviderOperation } from "./workspace-provider-runtime";

const workspaceMergeGitEnvironment = () => {
  // Command-scoped Git configuration can contain credentials. Keep the backing
  // intact if the provider cannot use the same configuration as the merge.
  if (Number(process.env.GIT_CONFIG_COUNT ?? "0") !== 0 || process.env.GIT_CONFIG_PARAMETERS)
    throw new Error("Guarded cleanup requires Git policy from configuration files instead of command-scoped settings.");
  return Object.fromEntries(
    ["XDG_CONFIG_HOME", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM", "GIT_CONFIG_NOSYSTEM"].flatMap((name) => {
      const value = process.env[name];
      return value === undefined ? [] : [[name, value]];
    }),
  );
};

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
    operation: string;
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
  const providerRef = current.provider_ref_json;
  const sourceRoot = providerRef?.data.sourceRoot;
  const expectedBranch = `workspace/${workspace.workspace_shorthand}`;
  const ownedPath = join(await canonicalWorkspacePath(managedWorkspacesRoot()), current.id);
  if (
    current.provider_operation_id ||
    (current.provider_state !== "ready" && !pending) ||
    current.provider_id !== workspace.provider_id ||
    current.branch !== branch ||
    !current.root_path ||
    current.root_path !== workspace.root_path ||
    providerRef?.data.worktreeRoot !== worktreePath ||
    typeof sourceRoot !== "string" ||
    (await canonicalWorkspacePath(sourceRoot)) !== repo ||
    (await canonicalWorkspacePath(worktreePath)) !== ownedPath ||
    ![expectedBranch, `${expectedBranch}-${current.id}`].includes(branch)
  ) {
    throw new Error("The workspace backing changed after the merge.");
  }

  const handle = await findWorkspaceProvider(deps, {
    projectId: current.project_id,
    providerId: current.provider_id,
    workspaceId: current.id,
    workspaceDir: current.root_path,
  });
  const remove = handle?.provider.removeMergedCheckout;
  if (!handle || !remove || !handle.provider.removeMergedSource)
    throw new Error("The workspace provider does not support guarded merge cleanup. Update or re-enable the provider.");

  const processEnvironment = workspaceMergeGitEnvironment();
  const removeCheckout = async (authorizeRemoval: WorkspaceProviderMergedCheckoutInput["authorizeRemoval"]) => {
    let authorized = false;
    await runWorkspaceProviderOperation(
      handle,
      (ctx, signal) =>
        remove(ctx, {
          operationId: merged.operation,
          projectId: current.project_id,
          workspaceId: current.id,
          providerRef: providerRef as WorkspaceProviderRef,
          async authorizeRemoval() {
            signal.throwIfAborted();
            if (!(await workspaceMergeOnTarget(repo, merged)))
              throw new Error("The squash commit is no longer on the target branch.");
            const state = await authorizeRemoval();
            if (
              (await canonicalWorkspacePath(sourceRoot)) !== repo ||
              (await canonicalWorkspacePath(worktreePath)) !== ownedPath
            )
              throw new Error("The workspace backing changed after the merge.");
            signal.throwIfAborted();
            await releaseWorkspaceAttachments(deps, current);
            signal.throwIfAborted();
            authorized = true;
            return state;
          },
        }),
      { timeoutMs: null, processEnvironment },
    );
    if (!authorized || lstatSync(ownedPath, { throwIfNoEntry: false }))
      throw new Error("The workspace provider did not complete guarded checkout removal.");
  };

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
    const ignored = await gitBytes(ownedPath, ["ls-files", "-z", "--others", "--ignored", "--exclude-standard"]);
    const paths = ignored.toString().split("\0").filter(Boolean);
    if (!ignored.equals(Buffer.from(ignored.toString())) || paths.some((path) => !generated.includes(path)))
      throw new Error("The workspace has ignored files.");
    return paths;
  };
  if (!(await workspaceMergeOnTarget(repo, merged)))
    throw new Error("The squash commit is no longer on the target branch.");
  if (pending && !lstatSync(ownedPath, { throwIfNoEntry: false })) {
    await removeCheckout(async () => {
      if (lstatSync(ownedPath, { throwIfNoEntry: false })) throw new Error("The checkout reappeared during cleanup.");
      return { state: "missing" };
    });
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
    await removeCheckout(async () => {
      // Scan after the other callbacks. The provider also uses non-forced removal.
      const ignoredPaths = await checkWorkspace();
      removalStarted = true;
      return { state: "present", ignoredPaths };
    });
  } catch (error) {
    await restoreIntactCheckout(deps, current, ownedPath, branchRef, pending || removalStarted);
    throw error;
  }
  return true;
};

export const removeMergedBranch = async (
  deps: WorkspacesRouteDeps,
  merged: {
    workspace: WorkspaceMergeSnapshot;
    operation: string;
    repo: string;
    branch: string;
    worktreePath: string;
    sourceSha: string;
    commitSha: string;
    targetRef: string;
  },
) => {
  const { workspace, repo, branch, worktreePath } = merged;
  const current = await deps.workspaceService.get(workspace.id);
  const providerRef = current?.provider_ref_json;
  const sourceRoot = providerRef?.data.sourceRoot;
  if (
    !current?.deleted_at ||
    current.project_id !== workspace.project_id ||
    current.provider_id !== workspace.provider_id ||
    current.branch !== branch ||
    providerRef?.data.worktreeRoot !== worktreePath ||
    typeof sourceRoot !== "string" ||
    (await canonicalWorkspacePath(sourceRoot)) !== repo
  )
    throw new Error("The workspace backing changed after the merge.");

  const handle = await findWorkspaceProvider(deps, {
    projectId: workspace.project_id,
    providerId: workspace.provider_id,
  });
  const remove = handle?.provider.removeMergedSource;
  if (!handle || !remove)
    throw new Error("The workspace provider does not support guarded merge cleanup. Update or re-enable the provider.");
  await runWorkspaceProviderOperation(
    handle,
    (ctx) =>
      remove(ctx, {
        operationId: merged.operation,
        projectId: workspace.project_id,
        workspaceId: workspace.id,
        providerRef: providerRef as WorkspaceProviderRef,
        sourceBranch: branch,
        sourceRevision: merged.sourceSha,
        targetRef: merged.targetRef,
        mergeRevision: merged.commitSha,
      }),
    { timeoutMs: null, processEnvironment: workspaceMergeGitEnvironment() },
  );
};
