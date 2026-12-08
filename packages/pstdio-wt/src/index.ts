export { listBranches } from "./branches";
export { commitChanges } from "./commit";
export { copyIgnored } from "./copy-ignored";
export type { DiffSummary, FileDiff, FileDiffSummary, WorktreeDiff, WorktreeDiffSummaryFiles } from "./diff";
export { getWorktreeDiff, getWorktreeDiffFile, getWorktreeDiffSummary, getWorktreeDiffSummaryFiles } from "./diff";
export { GitError, GitUnavailableError, git, gitBytes, isGitAvailable, requireGitExecutable } from "./git";
export { mergeWorktree } from "./merge";
export { rebaseOntoTarget } from "./rebase";
export { resolveLatestBase } from "./resolve-base";
export { runSetup, runSetupScript } from "./setup";
export { getWorktreeStatus } from "./status";
export type {
  BranchInfo,
  CommitResult,
  MergeResult,
  RebaseResult,
  SetupResult,
  StagingPolicy,
  WorktreeInfo,
  WorktreeStatus,
} from "./types";
export {
  branchExists,
  createWorktree,
  findWorktreeByBranch,
  listWorktrees,
  removeWorktree,
  removeWorktreeAndBranch,
  worktreePath,
} from "./worktree";
