import { realpath } from "node:fs/promises";
import { gitEvents } from "pstdio-api-contracts/extension-kernel";
import { fireExtensionEvent } from "../extensions/extension-event-runtime";
import type { WorkspaceMergeRouteDeps } from "./deps";
import { deleteWorkspace } from "./workspace-deletion";
import { removeMergedBranch, removeMergedWorktree } from "./workspace-merge-cleanup";
import {
  mergeWorkspaceCommit,
  serializeRepositoryMerge,
  verifyWorkspaceMergeMarker,
  WorkspaceMergeError,
  workspaceMergeOnTarget,
} from "./workspace-merge-git";
import { workspaceMergeSnapshotSchema } from "./workspace-merge-receipts";
import type { WorkspaceRecord } from "./workspace-provider-projection";

const mergeTarget = (workspace: WorkspaceRecord | null) => {
  const backing = workspace?.provider_ref_json?.data;
  const repo = backing?.sourceRoot;
  const worktreePath = backing?.worktreeRoot ?? workspace?.root_path;
  if (
    !workspace ||
    workspace.deleted_at ||
    workspace.provider_id !== "pstdio.worktree" ||
    typeof repo !== "string" ||
    typeof worktreePath !== "string" ||
    workspace.provider_state !== "ready" ||
    workspace.execution_kind !== "local" ||
    !workspace.provider_capabilities_json.merge ||
    !workspace.root_path ||
    !workspace.branch
  ) {
    throw new WorkspaceMergeError(
      `Workspace cannot be merged: ${workspace?.workspace_shorthand ?? "workspace unavailable"}`,
    );
  }
  return { repo, workspace, branch: workspace.branch, worktreePath };
};

const effect = async (run: () => Promise<void>) => {
  try {
    await run();
    return { status: "succeeded" as const };
  } catch (error) {
    return { status: "failed" as const, error: error instanceof Error ? error.message : String(error) };
  }
};

type StoredReceipt = NonNullable<
  Awaited<ReturnType<WorkspaceMergeRouteDeps["workspaceMergeReceipts"]["findByCommit"]>>
>;

const finishWorkspaceMergeCleanup = (
  deps: WorkspaceMergeRouteDeps,
  workspace: WorkspaceRecord,
  recorded: StoredReceipt & { commitSha: string },
) =>
  effect(() =>
    serializeRepositoryMerge(recorded.repo, async () => {
      const branch = recorded.workspace.branch;
      if (!workspace.deleted_at) {
        await deleteWorkspace(deps, workspace, {
          preserveMergedWork: true,
          deleteProviderBackedWorkspace: (cleanupDeps, current) =>
            removeMergedWorktree(cleanupDeps, current, { ...recorded, branch }),
        });
      }
      try {
        await removeMergedBranch(deps, { ...recorded, branch });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`The checkout was removed, but branch cleanup did not complete. ${message}`, {
          cause: error,
        });
      }
    }),
  );

export const mergeWorkspace = async (deps: WorkspaceMergeRouteDeps, initial: WorkspaceRecord, deleteAfter: boolean) => {
  const repo = await realpath(mergeTarget(initial).repo);
  const receipts = deps.workspaceMergeReceipts;
  const { workspace, commitSha, sourceSha, recording, recorded } = await serializeRepositoryMerge(repo, () =>
    deps.workspaceService.maintenance.runExclusive(initial.id, async () => {
      const current = mergeTarget(await deps.workspaceService.get(initial.id));
      if ((await realpath(current.repo)) !== repo)
        throw new WorkspaceMergeError("The merge target changed. Try again.");
      const snapshot = workspaceMergeSnapshotSchema.parse({
        ...current.workspace,
        anchors_json: current.workspace.anchors_json ?? [],
      });
      const location = { workspace: snapshot, repo, worktreePath: current.worktreePath };
      const merged = await mergeWorkspaceCommit(repo, current.branch, snapshot.workspace_shorthand, {
        prepare: (before) => receipts.prepare({ ...location, ...before }),
        prepareCommit: (commit) => receipts.prepareCommit({ ...location, ...commit }),
        discard: (operation, commitSha) => receipts.remove(snapshot.project_id, operation, commitSha),
      });
      const recorded = { ...location, ...merged };
      const recording = await effect(() => receipts.finalize(recorded));
      return { ...current, ...merged, recording, recorded };
    }),
  );

  if (recording.status === "failed") {
    const error =
      "Could not finalize the merge receipt. Replay the verified merge hook after checking local host storage.";
    return {
      repo,
      commitSha,
      sourceSha,
      cleanup: deleteAfter ? { status: "failed" as const, error } : { status: "skipped" as const },
      event: { status: "failed" as const, error },
    };
  }
  if (!(await workspaceMergeOnTarget(repo, recorded))) {
    const error =
      "Git recorded the squash commit, but it no longer appears on the original target branch. Reconcile this merge manually.";
    return {
      repo,
      commitSha,
      sourceSha,
      cleanup: deleteAfter ? { status: "failed" as const, error } : { status: "skipped" as const },
      event: { status: "failed" as const, error, replayable: false },
    };
  }
  const cleanup = deleteAfter
    ? await finishWorkspaceMergeCleanup(deps, workspace, recorded)
    : { status: "skipped" as const };

  const event = (await workspaceMergeOnTarget(repo, recorded))
    ? await sendMergeEvent(deps, recorded, commitSha, true)
    : {
        status: "failed" as const,
        replayable: false,
        error: "The squash commit is no longer on the original target branch. Reconcile this merge manually.",
      };
  return { repo, commitSha, sourceSha, cleanup, event };
};

const sendMergeEvent = (
  deps: WorkspaceMergeRouteDeps,
  receipt: StoredReceipt,
  commitSha: string,
  allowLiveWorkspace: boolean,
) =>
  effect(async () => {
    const { workspace, repo, worktreePath, sourceSha } = receipt;
    const delivery = await fireExtensionEvent(
      deps,
      workspace.project_id,
      gitEvents.merged,
      {
        projectId: workspace.project_id,
        worktreePath,
        commitSha,
        sourceCommitSha: sourceSha,
        anchors: workspace.anchors_json,
      },
      { kind: "workspace-merge", workspace, repoPath: repo, allowLiveWorkspace },
    );
    if (delivery.diagnostics?.length) throw new Error(delivery.diagnostics.map(({ message }) => message).join("\n"));
  });

export const resumeWorkspaceMerge = async (
  deps: WorkspaceMergeRouteDeps,
  workspace: WorkspaceRecord,
  commitSha: string,
  operation: "cleanup" | "event",
) => {
  const receipt = await deps.workspaceMergeReceipts.findByCommit(workspace.project_id, commitSha);
  if (
    !receipt ||
    receipt.workspace.project_id !== workspace.project_id ||
    receipt.workspace.id !== workspace.id ||
    receipt.commitSha !== commitSha
  )
    throw new WorkspaceMergeError(
      "The original workspace merge receipt could not be verified. Reconcile this merge manually.",
    );
  const proof = { ...receipt, commitSha };
  await verifyWorkspaceMergeMarker(receipt.repo, proof);
  if (!(await workspaceMergeOnTarget(receipt.repo, proof)))
    throw new WorkspaceMergeError("The verified merge commit is no longer on the original target branch.");
  const cleanup =
    operation === "cleanup"
      ? await finishWorkspaceMergeCleanup(deps, workspace, proof)
      : { status: "skipped" as const };
  const event =
    operation === "event" ? await sendMergeEvent(deps, receipt, commitSha, false) : { status: "skipped" as const };
  return {
    repo: receipt.repo,
    commitSha,
    sourceSha: receipt.sourceSha,
    cleanup,
    event,
  };
};
