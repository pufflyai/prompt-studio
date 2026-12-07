import { expect, mock, test } from "bun:test";
import { mergeWorkspace } from "./merge-workspace";
import { makeWorkspace } from "./workspace.test-fixture";

const input = { projectId: "proj-1", workspaceShorthand: "PS-1_A1", deleteAfter: true };
const workspace = makeWorkspace({ workspace_shorthand: input.workspaceShorthand });
const committed = { repo: "/repo", commitSha: "merged-sha", sourceSha: "source-sha" };

test("prints the host's merge commit and cleanup outcome", async () => {
  const merge = mock(async () => ({
    ...committed,
    cleanup: { status: "succeeded" as const },
    event: { status: "succeeded" as const },
  }));
  const log = mock();

  await mergeWorkspace(input, { getWorkspace: async () => workspace as never, merge, log });

  expect(merge).toHaveBeenCalledWith(workspace.id, { deleteAfter: true });
  expect(log.mock.calls).toEqual([
    ["Merged workspace PS-1_A1 as a squash commit (merged-sha)."],
    ["Deleted workspace PS-1_A1."],
  ]);
});

test("reports the committed merge even when cleanup or event delivery fails", async () => {
  const log = mock();
  await expect(
    mergeWorkspace(input, {
      getWorkspace: async () => workspace as never,
      merge: async () => ({
        ...committed,
        cleanup: { status: "failed", error: "worktree busy" },
        event: { status: "failed", error: "hook failed" },
      }),
      log,
    }),
  ).rejects.toThrow("Preserve any remaining workspace changes");

  expect(log.mock.calls).toEqual([
    ["Merged workspace PS-1_A1 as a squash commit (merged-sha)."],
    ["Git merged event dispatch failed: hook failed"],
    ["To replay the hooks: pst workspaces merge --id ws-1 --replay-commit merged-sha"],
    ["To retry cleanup: pst workspaces merge --id ws-1 --cleanup-commit merged-sha"],
  ]);
});

test("does not submit a merge for an unknown workspace", async () => {
  const merge = mock();
  await expect(mergeWorkspace(input, { getWorkspace: async () => null, merge, log: mock() })).rejects.toThrow(
    "Workspace not found: PS-1_A1",
  );
  expect(merge).not.toHaveBeenCalled();
});

test("retries cleanup against the recorded commit without resolving or merging the workspace", async () => {
  const getWorkspace = mock(async () => null);
  const merge = mock(async () => ({
    ...committed,
    cleanup: { status: "succeeded" as const },
    event: { status: "skipped" as const },
  }));
  const log = mock();

  await mergeWorkspace(
    { ...input, workspaceShorthand: workspace.id, cleanupCommit: committed.commitSha },
    {
      getWorkspace,
      merge,
      log,
    },
  );

  expect(getWorkspace).not.toHaveBeenCalled();
  expect(merge).toHaveBeenCalledWith(workspace.id, { cleanupCommit: committed.commitSha });
  expect(log).toHaveBeenCalledWith("Finished workspace cleanup for merged-sha.");
});
