import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { join } from "node:path";
import { commitChanges } from "./commit";
import { git } from "./git";
import { mergeWorktree } from "./merge";
import { createTempRepo } from "./test-helpers";
import type { HookDispatch } from "./types";
import { createWorktree } from "./worktree";

const noopDispatch = (): HookDispatch => ({
  firePreHook: mock(() => Promise.resolve({ rejected: false })),
  firePostHook: mock(() => Promise.resolve()),
});

let repo: Awaited<ReturnType<typeof createTempRepo>>;

beforeEach(async () => {
  repo = await createTempRepo();
});

afterEach(async () => {
  await repo.cleanup();
});

describe("mergeWorktree", () => {
  test("fast-forwards the target and reports the merge to hooks", async () => {
    const wtPath = join(repo.dir, "wt-merge");
    await createWorktree({ repoRoot: repo.dir, branch: "task/merge", path: wtPath });

    await Bun.write(join(wtPath, "feature.txt"), "feature content");
    await commitChanges({ worktreePath: wtPath, message: "add feature" });

    const dispatch = noopDispatch();
    const result = await mergeWorktree({
      dispatch,
      repoRoot: repo.dir,
      branch: "task/merge",
      target: "main",
    });

    expect(result.merged).toBe(true);
    expect(result.target).toBe("main");
    expect(result.sha).toHaveLength(40);

    const mainLog = await git(repo.dir, ["log", "-1", "--format=%s"]);
    expect(mainLog).toBe("add feature");

    expect(dispatch.firePreHook).toHaveBeenCalledWith("preMerge", {
      repoPath: repo.dir,
      branch: "task/merge",
      target: "main",
      squash: false,
      commitMessage: null,
    });

    expect(dispatch.firePostHook).toHaveBeenCalledWith(
      "postMerge",
      expect.objectContaining({
        repoPath: repo.dir,
        branch: "task/merge",
        target: "main",
        squash: false,
        commitSha: result.sha,
      }),
    );
  });

  test("squash merges a diverged branch", async () => {
    const wtPath = join(repo.dir, "wt-merge");
    await createWorktree({ repoRoot: repo.dir, branch: "task/diverge", path: wtPath });

    // commit on the worktree branch
    await Bun.write(join(wtPath, "feature.txt"), "feature");
    await commitChanges({ worktreePath: wtPath, message: "branch commit" });

    // commit on main to diverge
    await Bun.write(join(repo.dir, "main-change.txt"), "main change");
    await git(repo.dir, ["add", "."]);
    await git(repo.dir, ["commit", "-m", "main commit"]);

    const result = await mergeWorktree({
      repoRoot: repo.dir,
      branch: "task/diverge",
      target: "main",
      squash: true,
    });

    expect(result.merged).toBe(true);
    expect(result.target).toBe("main");
  });

  test("pre-merge hook aborts merge on failure", async () => {
    const wtPath = join(repo.dir, "wt-merge");
    await createWorktree({ repoRoot: repo.dir, branch: "task/hook-fail", path: wtPath });

    const dispatch: HookDispatch = {
      firePreHook: mock(() => Promise.resolve({ rejected: true, reason: "blocked" })),
      firePostHook: mock(() => Promise.resolve()),
    };

    await Bun.write(join(wtPath, "feature.txt"), "feature");
    await commitChanges({ worktreePath: wtPath, message: "add feature" });

    await expect(
      mergeWorktree({ repoRoot: repo.dir, branch: "task/hook-fail", target: "main", dispatch }),
    ).rejects.toThrow("HOOK preMerge FAILED");
  });

  test("rejects a diverged fast-forward and reports the conflict", async () => {
    const wtPath = join(repo.dir, "wt-merge");
    await createWorktree({ repoRoot: repo.dir, branch: "task/conflict", path: wtPath });

    const dispatch = noopDispatch();

    await Bun.write(join(wtPath, "feature.txt"), "feature");
    await commitChanges({ worktreePath: wtPath, message: "branch commit" });

    await Bun.write(join(repo.dir, "main-change.txt"), "main change");
    await git(repo.dir, ["add", "."]);
    await git(repo.dir, ["commit", "-m", "main commit"]);

    await expect(
      mergeWorktree({ repoRoot: repo.dir, branch: "task/conflict", target: "main", dispatch }),
    ).rejects.toThrow("Merge of task/conflict into main failed");

    expect(dispatch.firePostHook).toHaveBeenCalledWith(
      "onConflict",
      expect.objectContaining({
        repoPath: repo.dir,
        branch: "task/conflict",
        target: "main",
        operation: "merge",
      }),
    );
  });
});
