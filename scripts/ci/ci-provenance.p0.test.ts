import { expect, test } from "bun:test";
import { isQueueRun } from "./ci-provenance";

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
