import { realpath } from "node:fs/promises";
import { gitEvents } from "pstdio-api-contracts/extension-kernel";
import { git } from "pstdio-wt";
import { fireExtensionEvent } from "../extensions/extension-event-runtime";
import type { WorkspaceMergeRouteDeps } from "./deps";
import { deleteWorkspace } from "./workspace-deletion";
import {
  mergeWorkspaceCommit,
  readWorkspaceMergeMarker,
  serializeRepositoryMerge,
  WorkspaceMergeError,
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
  return { repo, workspace, branch: workspace.branch, worktree: workspace.root_path, worktreePath };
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

export const mergeWorkspace = async (deps: WorkspaceMergeRouteDeps, initial: WorkspaceRecord, deleteAfter: boolean) => {
  const repo = await realpath(mergeTarget(initial).repo);
  const receipts = deps.workspaceMergeReceipts;
  const { workspace, branch, worktree, commitSha, sourceSha, recording, recorded } = await serializeRepositoryMerge(
    repo,
    () =>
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
          discard: (operation) => receipts.remove(snapshot.project_id, operation),
        });
        const recorded = { ...location, ...merged };
        const recording = await effect(() => receipts.finalize(recorded));
        return { ...current, ...merged, recording, recorded };
      }),
  );

  if (recording.status === "failed") {
    const error = "Could not finalize the merge receipt. Reconcile this merge manually.";
    return {
      repo,
      commitSha,
      sourceSha,
      cleanup: deleteAfter ? { status: "failed" as const, error } : { status: "skipped" as const },
      event: { status: "failed" as const, error },
    };
  }
  const cleanup = deleteAfter
    ? await effect(() =>
        deleteWorkspace(deps, workspace, {
          beforeProviderDelete: async (current) => {
            if (current.root_path !== worktree || current.branch !== branch)
              throw new Error("The workspace changed after the merge.");
            if (await git(worktree, ["status", "--porcelain"]))
              throw new Error("The workspace has uncommitted changes.");
            const branchRef = `refs/heads/${branch}`;
            if (
              (await git(worktree, ["symbolic-ref", "-q", "HEAD"]).catch(() => undefined)) !== branchRef ||
              (await git(repo, ["rev-parse", "--verify", branchRef])) !== sourceSha
            )
              throw new Error("The workspace branch changed after the merge.");
          },
        }),
      )
    : { status: "skipped" as const };

  const event = await sendMergeEvent(deps, recorded, commitSha, true);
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

export const replayWorkspaceMerge = async (
  deps: WorkspaceMergeRouteDeps,
  workspace: WorkspaceRecord,
  commitSha: string,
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
  const marker = await readWorkspaceMergeMarker(receipt.repo, commitSha);
  if (marker.operation !== receipt.operation || marker.sourceSha !== receipt.sourceSha)
    throw new WorkspaceMergeError("The commit does not match the stored workspace merge receipt.");
  await git(receipt.repo, ["merge-base", "--is-ancestor", commitSha, receipt.targetRef]).catch(() => {
    throw new WorkspaceMergeError("The verified merge commit is no longer on the original target branch.");
  });
  const event = await sendMergeEvent(deps, receipt, commitSha, false);
  return {
    repo: receipt.repo,
    commitSha,
    sourceSha: receipt.sourceSha,
    cleanup: { status: "skipped" as const },
    event,
  };
};
