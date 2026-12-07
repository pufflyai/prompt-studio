import type { ExtensionContextBase, WorkspaceProviderResolveInput } from "@pstdio/sdk/extensions";
import { git } from "./git";
import { readGitRef } from "./worktree-ref";

export const removeMergedCheckout = async (
  ctx: ExtensionContextBase,
  input: WorkspaceProviderResolveInput & {
    authorizeRemoval(): Promise<{ state: "present"; ignoredPaths: string[] } | { state: "missing" }>;
  },
) => {
  const { sourceRoot, worktreeRoot } = readGitRef(input.providerRef);
  // A retry can carry a receipt for a checkout that Git already removed.
  const authorization = await input.authorizeRemoval();
  if (authorization.state === "missing") {
    const entries = (await git(ctx, ["worktree", "list", "--porcelain", "-z"], sourceRoot)).split("\0");
    if (!entries.includes(`worktree ${worktreeRoot}`)) return;
    await input.authorizeRemoval();
  } else {
    // Refuse ignored files added while the provider was opening the removal process.
    const { stdout } = await ctx.process.runOrThrow({
      command: ["git", "ls-files", "-z", "--others", "--ignored", "--exclude-standard"],
      cwd: worktreeRoot,
    });
    const approved = authorization.ignoredPaths.map((path) => `${path}\0`).join("");
    if (stdout !== approved) throw new Error("The workspace has ignored files.");
  }
  await git(ctx, ["-c", "status.showUntrackedFiles=all", "worktree", "remove", worktreeRoot], sourceRoot);
};

type MergedSource = WorkspaceProviderResolveInput & {
  sourceBranch: string;
  sourceRevision: string;
  targetRef: string;
  mergeRevision: string;
};

const updateRefs = (ctx: ExtensionContextBase, cwd: string, commands: string) =>
  // Git supplies its shell on every supported platform. Pass the transaction as data.
  git(
    ctx,
    [
      "-c",
      'alias.pstdio-update-refs=!f() { printf "%s" "$1" | git update-ref --no-deref --stdin; }; f',
      "pstdio-update-refs",
      commands,
    ],
    cwd,
  );

export const removeMergedSource = async (ctx: ExtensionContextBase, input: MergedSource) => {
  const { sourceRoot } = readGitRef(input.providerRef);
  const { sourceBranch, sourceRevision, targetRef, mergeRevision } = input;
  const branchRef = `refs/heads/${sourceBranch}`;
  const checkedOut = async () =>
    (await git(ctx, ["worktree", "list", "--porcelain"], sourceRoot)).split("\n").includes(`branch ${branchRef}`);
  const result = await ctx.process.run({
    command: ["git", "show-ref", "--verify", "--quiet", branchRef],
    cwd: sourceRoot,
  });
  if (result.exitCode !== 0 && result.exitCode !== 1)
    throw new Error(result.stderr.trim() || "The recorded source branch could not be inspected.");
  if (await checkedOut()) {
    if (result.exitCode === 1)
      throw new Error(
        "Another checkout points to the missing source branch. Reconcile it using the recorded source SHA.",
      );
    throw new Error("The workspace branch is checked out in another folder.");
  }
  if (result.exitCode === 1) return;
  const targetTip = await git(ctx, ["rev-parse", "--verify", targetRef], sourceRoot);
  const proof = await ctx.process.run({
    command: ["git", "merge-base", "--is-ancestor", mergeRevision, targetTip],
    cwd: sourceRoot,
  });
  if (proof.exitCode !== 0) throw new Error("The squash commit is no longer on the target branch.");
  await updateRefs(ctx, sourceRoot, `verify ${targetRef} ${targetTip}\ndelete ${branchRef} ${sourceRevision}\n`);

  // Another checkout can adopt the branch while Git prepares the ref transaction.
  if (await checkedOut()) {
    await updateRefs(ctx, sourceRoot, `create ${branchRef} ${sourceRevision}\n`);
    throw new Error("The workspace branch was checked out in another folder during cleanup.");
  }
};
