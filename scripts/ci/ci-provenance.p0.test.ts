import { expect, test } from "bun:test";
import { isQueueRun, queueRunPage } from "./ci-provenance";

const sha = "a".repeat(40);
const fallback = {
  head_sha: sha,
  event: "workflow_dispatch",
  head_branch: `gh-readonly-queue/main/pr-3339-${"b".repeat(40)}`,
  actor: { login: "github-actions[bot]" },
};

test("only the Actions bot on the matching main queue commit may supply dispatched evidence", () => {
  expect(isQueueRun(fallback, sha)).toBe(true);
  expect(isQueueRun(fallback, "b".repeat(40))).toBe(false);
  expect(isQueueRun({ ...fallback, actor: { login: "maintainer" } }, sha)).toBe(false);
  expect(isQueueRun({ ...fallback, head_branch: "chore/version-psx-extensions" }, sha)).toBe(false);
  expect(isQueueRun({ ...fallback, head_branch: null }, sha)).toBe(false);
  expect(isQueueRun({ ...fallback, event: "push" }, sha)).toBe(false);
});

test("ordinary merge groups remain eligible for the existing tree and build checks", () => {
  expect(isQueueRun({ ...fallback, event: "merge_group", actor: null }, "b".repeat(40))).toBe(true);
});

test("queue discovery finds successful runs omitted by GitHub's status filter", async () => {
  const merged = {
    id: 51302602473,
    head_sha: "2e9e7eefc2121d921b07790ac36cc9483ebea079",
    event: "merge_group",
    conclusion: "success",
    run_attempt: 1,
  };
  const request = async (url: string) => {
    const query = new URL(url).searchParams;
    const runs = [
      { ...merged, id: 1, conclusion: null },
      { ...merged, id: 2, conclusion: "failure" },
      { ...merged, id: 3, event: "push" },
      merged,
    ];
    return Response.json({ workflow_runs: query.has("status") ? [] : runs });
  };

  expect(await queueRunPage(request, "https://api.github.com/repos/example/project", 1, merged.head_sha)).toEqual([
    merged,
  ]);
});
