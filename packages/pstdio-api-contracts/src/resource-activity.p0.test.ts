import { expect, test } from "bun:test";
import { publishResourceActivitySchema } from "./resource-activity";

test("comments can contain a file without text, while empty comments and outcomes are rejected", () => {
  expect(
    publishResourceActivitySchema.safeParse({ key: "file", kind: "comment", body: "", attachmentIds: ["file"] })
      .success,
  ).toBe(true);
  expect(publishResourceActivitySchema.safeParse({ key: "empty", kind: "comment", body: " " }).success).toBe(false);
  expect(
    publishResourceActivitySchema.safeParse({ key: "empty-change", kind: "change", body: "", attachmentIds: ["file"] })
      .success,
  ).toBe(false);
});

test("outcomes identify their revision with any label, not only a Git commit", () => {
  const outcome = (headSha: string, baseSha?: string) =>
    publishResourceActivitySchema.safeParse({
      key: "handin",
      kind: "implementation",
      body: "Done",
      revision: { workspaceId: "ws", sessionId: "session", headSha, baseSha, revision: 1 },
    }).success;
  expect(outcome("ps-20-export@4be1c9e", "main")).toBe(true);
  expect(outcome("a".repeat(40))).toBe(true);
  expect(outcome("")).toBe(false);
  expect(outcome("x".repeat(257))).toBe(false);
});
