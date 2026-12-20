import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { git } from "./git";
import { getWorktreeStatus } from "./status";
import { createTempRepo } from "./test-helpers";
import { createWorktree } from "./worktree";

let repo: Awaited<ReturnType<typeof createTempRepo>>;

beforeEach(async () => {
  repo = await createTempRepo();
});

afterEach(async () => {
  await repo.cleanup();
});

describe("getWorktreeStatus", () => {
  test("tracks a clean worktree through an edit and commit", async () => {
    const worktreePath = join(repo.dir, "wt-status");
    await createWorktree({ repoRoot: repo.dir, branch: "task/status", path: worktreePath });
    const read = () => getWorktreeStatus({ repoRoot: repo.dir, worktreePath, base: "main" });
    expect(await read()).toMatchObject({
      branch: "task/status",
      dirty: false,
      conflicts: false,
      aheadOfBase: 0,
      behindBase: 0,
    });
    await Bun.write(join(worktreePath, "new-file.txt"), "hello");
    expect((await read()).dirty).toBe(true);
    await git(worktreePath, ["add", "."]);
    await git(worktreePath, ["commit", "-m", "new commit"]);
    expect(await read()).toMatchObject({ dirty: false, aheadOfBase: 1, behindBase: 0 });
  });
});
