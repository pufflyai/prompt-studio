import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { GitError, git } from "pstdio-wt";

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
type CommittedMerge = PreparedMerge & { commitSha: string };

const workInProgress = async (repo: string) => {
  const names = [
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-apply",
    "rebase-merge",
    "sequencer",
    "BISECT_LOG",
  ];
  const paths = await git(repo, ["rev-parse", ...names.flatMap((name) => ["--git-path", name])]);
  return paths.split("\n").some((path) => existsSync(resolve(repo, path)));
};

const runHook = async (repo: string, name: string, args: string[] = []) => {
  try {
    await git(repo, ["hook", "run", "--ignore-missing", name, ...(args.length ? ["--", ...args] : [])]);
  } catch (error) {
    if (!(error instanceof GitError) || !error.stderr.includes("'hook' is not a git command")) throw error;
    const path = resolve(repo, await git(repo, ["rev-parse", "--git-path", `hooks/${name}`]));
    // Older Git can run the same hook in its own shell. Paths remain arguments.
    await git(repo, [
      "-c",
      'alias.pstdio-run-hook=!f() { if [ -x "$1" ]; then exec "$@"; fi; }; f',
      "pstdio-run-hook",
      path,
      ...args,
    ]);
  }
};

const stageSquash = async (repo: string, { before, sourceSha }: PreparedMerge, verifyCheckout: () => Promise<void>) => {
  let tree: string;
  try {
    tree = await git(repo, ["merge-tree", "--write-tree", before, sourceSha]);
  } catch (error) {
    if (!(error instanceof GitError)) throw error;
    if (error.exitCode === 1) throw new WorkspaceMergeError("Merge conflict", { cause: error });
    if (error.exitCode !== 129) throw error;
    // Older Git only supports the three-tree form. Its normal squash leaves a
    // conflicted index for the user to reconcile and never advances the branch.
    await verifyCheckout();
    await git(repo, ["merge", "--squash", sourceSha]);
    return;
  }
  await verifyCheckout();
  await git(repo, ["read-tree", "-m", "-u", before, tree]);
};

const writeMergeCommit = async (repo: string, prepared: PreparedMerge, message: string) => {
  const temporary = await mkdtemp(join(tmpdir(), "pstdio-git-merge-"));
  const file = join(temporary, "COMMIT_EDITMSG");
  try {
    await runHook(repo, "pre-commit");
    await writeFile(file, message, { mode: 0o600 });
    await runHook(repo, "prepare-commit-msg", [file, "message"]);
    await runHook(repo, "commit-msg", [file]);
    const tree = await git(repo, ["write-tree"]);
    if (tree === (await git(repo, ["rev-parse", `${prepared.before}^{tree}`])))
      throw new WorkspaceMergeError("The squash has no changes to commit.");
    const sign = await git(repo, ["config", "--type=bool", "--get", "commit.gpgSign"]).catch((error: unknown) => {
      if (error instanceof GitError && error.exitCode === 1) return "false";
      throw error;
    });
    const commitSha = await git(repo, [
      "commit-tree",
      tree,
      "-p",
      prepared.before,
      "-F",
      file,
      ...(sign === "true" ? ["-S"] : []),
    ]);
    await verifyWorkspaceMergeMarker(repo, { ...prepared, commitSha });
    return commitSha;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
};

export const mergeWorkspaceCommit = async (
  repo: string,
  branch: string,
  shorthand: string,
  receipt: {
    prepare: (input: PreparedMerge) => Promise<void>;
    prepareCommit: (input: CommittedMerge) => Promise<void>;
    discard: (operation: string, commitSha?: string) => Promise<void>;
  },
) => {
  if (await workInProgress(repo))
    throw new WorkspaceMergeError("Finish the Git operation already in progress before merging.");
  if (await git(repo, ["status", "--porcelain"])) throw new WorkspaceMergeError("Branch has uncommitted changes");
  const sourceSha = await git(repo, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`]);
  const targetRef = await git(repo, ["symbolic-ref", "HEAD"]);
  const before = await git(repo, ["rev-parse", targetRef]);
  const operation = crypto.randomUUID();
  const prepared = { operation, sourceSha, before, targetRef };
  const targetUnchanged = async () =>
    (await git(repo, ["symbolic-ref", "HEAD"]).catch(() => undefined)) === targetRef &&
    (await git(repo, ["rev-parse", "HEAD"]).catch(() => undefined)) === before;
  const verifyCheckout = async () => {
    if (!(await targetUnchanged()) || (await workInProgress(repo)) || (await git(repo, ["status", "--porcelain"])))
      throw new WorkspaceMergeError("The target checkout changed while preparing the merge. Try again.");
  };
  await receipt.prepare(prepared);
  try {
    await verifyCheckout();
  } catch (error) {
    await receipt.discard(operation);
    throw error;
  }

  const subject = `workspace(${shorthand}): squash merge`;
  const message = `${subject}\n\nPstdio-Merge: ${operation} ${sourceSha}\n`;
  let commitSha: string | undefined;
  try {
    await stageSquash(repo, prepared, verifyCheckout);
    commitSha = await writeMergeCommit(repo, prepared, message);
    await receipt.prepareCommit({ ...prepared, commitSha });
    if (!(await targetUnchanged()) || (await workInProgress(repo)))
      throw new WorkspaceMergeError(
        "The target checkout changed while preparing the merge. Inspect it before retrying.",
      );
    // Advance the named target only while its captured parent still matches.
    await git(repo, ["update-ref", "--no-deref", "-m", `commit: ${subject}`, targetRef, commitSha, before]);
  } catch (error) {
    if (commitSha && (await workspaceMergeOnTarget(repo, { ...prepared, commitSha })))
      return { ...prepared, commitSha };
    if (!(await targetUnchanged()) || (await workInProgress(repo)))
      throw new WorkspaceMergeError("The target checkout changed during the merge. Inspect it before retrying.", {
        cause: error,
      });
    await receipt.discard(operation, commitSha);
    const reason = "Git could not complete the squash merge. Inspect staged changes before retrying.";
    throw new WorkspaceMergeError(error instanceof WorkspaceMergeError ? error.message : reason, { cause: error });
  }
  await runHook(repo, "post-commit").catch(() => {});
  return { ...prepared, commitSha };
};

export const verifyWorkspaceMergeMarker = async (repo: string, expected: CommittedMerge) => {
  const message = await git(repo, ["show", "-s", "--format=%B", expected.commitSha]);
  const markers = [...message.matchAll(/^Pstdio-Merge: ([0-9a-f-]{36}) ([0-9a-f]{40}|[0-9a-f]{64})$/gm)];
  const marker = markers.length === 1 ? markers[0] : undefined;
  if (marker?.[1] !== expected.operation || marker?.[2] !== expected.sourceSha)
    throw new WorkspaceMergeError("The commit does not match the stored workspace merge receipt.");
};

export const workspaceMergeOnTarget = (repo: string, expected: Pick<CommittedMerge, "commitSha" | "targetRef">) =>
  git(repo, ["merge-base", "--is-ancestor", expected.commitSha, expected.targetRef]).then(
    () => true,
    () => false,
  );
