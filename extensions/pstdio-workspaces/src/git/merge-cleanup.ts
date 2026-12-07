import type { ExtensionContextBase, WorkspaceProviderResolveInput } from "@pstdio/sdk/extensions";
import { git } from "./git";
import { readGitRef } from "./worktree-ref";

export const removeMergedCheckout = async (
  ctx: ExtensionContextBase,
  input: WorkspaceProviderResolveInput & {
    authorizeRemoval(): Promise<
      { state: "present"; ignoredPaths: string[]; gitExcludesFile: string } | { state: "missing" }
    >;
  },
) => {
  const { sourceRoot, worktreeRoot } = readGitRef(input.providerRef);
  // A retry can carry a receipt for a checkout that Git already removed.
  const authorization = await input.authorizeRemoval();
  const config = authorization.state === "present" ? ["-c", `core.excludesFile=${authorization.gitExcludesFile}`] : [];
  if (authorization.state === "missing") {
    const entries = (await git(ctx, ["worktree", "list", "--porcelain", "-z"], sourceRoot)).split("\0");
    if (!entries.includes(`worktree ${worktreeRoot}`)) return;
    await input.authorizeRemoval();
  } else {
    // Refuse ignored files added while the provider was opening the removal process.
    const { stdout } = await ctx.process.runOrThrow({
      command: ["git", ...config, "ls-files", "-z", "--others", "--ignored", "--exclude-standard"],
      cwd: worktreeRoot,
    });
    const approved = authorization.ignoredPaths.map((path) => `${path}\0`).join("");
    if (stdout !== approved) throw new Error("The workspace has ignored files.");
  }
  await git(ctx, [...config, "-c", "status.showUntrackedFiles=all", "worktree", "remove", worktreeRoot], sourceRoot);
};

type MergedSource = WorkspaceProviderResolveInput & {
  sourceBranch: string;
  sourceRevision: string;
  targetRef: string;
  mergeRevision: string;
  gitHooksPath: string;
};

type RefUpdateProcess = {
  started: Promise<void>;
  exited: Promise<{ code: number | null }>;
  write(data: string): Promise<void>;
  end(): Promise<void>;
  events(): AsyncIterable<{ type: string; data?: Uint8Array }>;
};

const updateRefs = async (ctx: ExtensionContextBase, cwd: string, hooksPath: string, commands: string) => {
  // The host only calls this optional operation on versions with the streaming process API.
  if (!("spawn" in ctx.process) || typeof ctx.process.spawn !== "function")
    throw new Error("This host cannot run a guarded Git ref transaction.");
  const child = ctx.process.spawn({
    command: ["git", "-c", `core.hooksPath=${hooksPath}`, "update-ref", "--no-deref", "--stdin"],
    cwd,
  }) as RefUpdateProcess;
  const drainErrors = async () => {
    const decoder = new TextDecoder();
    let stderr = "";
    for await (const event of child.events()) {
      if (event.type === "stderr" && event.data) stderr += decoder.decode(event.data, { stream: true });
    }
    return stderr + decoder.decode();
  };

  const writeTransaction = async () => {
    await child.started;
    await child.write(commands);
    await child.end();
  };
  const [exit, stderr] = await Promise.all([child.exited, drainErrors(), writeTransaction()]);
  if (exit.code !== 0) throw new Error(stderr.trim() || "Git could not update the recorded source branch.");
};

export const removeMergedSource = async (ctx: ExtensionContextBase, input: MergedSource) => {
  const { sourceRoot } = readGitRef(input.providerRef);
  const { sourceBranch, sourceRevision, targetRef, mergeRevision, gitHooksPath } = input;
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
  await updateRefs(
    ctx,
    sourceRoot,
    gitHooksPath,
    `verify ${targetRef} ${targetTip}\ndelete ${branchRef} ${sourceRevision}\n`,
  );

  // Another checkout can adopt the branch while Git prepares the ref transaction.
  if (await checkedOut()) {
    await updateRefs(ctx, sourceRoot, gitHooksPath, `create ${branchRef} ${sourceRevision}\n`);
    throw new Error("The workspace branch was checked out in another folder during cleanup.");
  }
};
