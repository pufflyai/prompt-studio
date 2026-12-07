import { git, mergeWorktree } from "pstdio-wt";

export class WorkspaceMergeError extends Error {}

const pendingMerges = new Map<string, Promise<unknown>>();

export const serializeRepositoryMerge = async <T>(repo: string, operation: () => Promise<T>): Promise<T> => {
  const pending = (pendingMerges.get(repo) ?? Promise.resolve()).catch(() => {}).then(operation);
  pendingMerges.set(repo, pending);
  try {
    return await pending;
  } finally {
    if (pendingMerges.get(repo) === pending) pendingMerges.delete(repo);
  }
};

type PreparedMerge = { operation: string; sourceSha: string; before: string; targetRef: string };

export const mergeWorkspaceCommit = async (
  repo: string,
  branch: string,
  shorthand: string,
  receipt: { prepare: (input: PreparedMerge) => Promise<void>; discard: (operation: string) => Promise<void> },
) => {
  if (await git(repo, ["status", "--porcelain"])) throw new WorkspaceMergeError("Branch has uncommitted changes");
  const sourceSha = await git(repo, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`]);
  const targetRef = await git(repo, ["symbolic-ref", "HEAD"]);
  const before = await git(repo, ["rev-parse", targetRef]);
  const targetUnchanged = async () =>
    (await git(repo, ["symbolic-ref", "HEAD"]).catch(() => undefined)) === targetRef &&
    (await git(repo, ["rev-parse", "HEAD"]).catch(() => undefined)) === before;
  const operation = crypto.randomUUID();
  await receipt.prepare({ operation, sourceSha, before, targetRef });
  if (!(await targetUnchanged()) || (await git(repo, ["status", "--porcelain"]))) {
    await receipt.discard(operation);
    throw new WorkspaceMergeError("The target checkout changed while preparing the merge. Try again.");
  }
  const marker = `Pstdio-Merge: ${operation} ${sourceSha}`;
  const message = `workspace(${shorthand}): squash merge\n\n${marker}`;
  let mergeFailure: unknown;
  try {
    await mergeWorktree({
      repoRoot: repo,
      branch: sourceSha,
      target: targetRef.slice("refs/heads/".length),
      expectedTarget: { ref: targetRef, commit: before },
      squash: true,
      message,
    });
  } catch (error) {
    mergeFailure = error;
  }

  // Verify the exact commit independently of the helper's final HEAD lookup.
  const commitSha = await git(repo, [
    "log",
    "--format=%H",
    "--fixed-strings",
    `--grep=${marker}`,
    `${before}..${targetRef}`,
  ]).catch(() => undefined);
  if (
    commitSha &&
    !commitSha.includes("\n") &&
    (await git(repo, ["rev-parse", `${commitSha}^`]).catch(() => undefined)) === before
  ) {
    return { operation, commitSha, sourceSha, before, targetRef };
  }
  if (mergeFailure && (await targetUnchanged())) {
    await git(repo, ["reset", "--merge"]);
    await receipt.discard(operation);
    throw new WorkspaceMergeError("Merge conflict", { cause: mergeFailure });
  }
  throw new WorkspaceMergeError("Could not verify the merge outcome. Inspect the target branch before retrying.", {
    cause: mergeFailure,
  });
};

export const readWorkspaceMergeMarker = async (repo: string, commitSha: string) => {
  const message = await git(repo, ["show", "-s", "--format=%B", commitSha]);
  const markers = [...message.matchAll(/^Pstdio-Merge: ([0-9a-f-]{36}) ([0-9a-f]{40}|[0-9a-f]{64})$/gm)];
  const marker = markers.length === 1 ? markers[0] : undefined;
  if (!marker?.[1] || !marker[2]) throw new WorkspaceMergeError("No matching workspace merge receipt was found.");
  return { operation: marker[1], sourceSha: marker[2] };
};
