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

test("outcomes may omit their revision, while a given revision must name an exact commit", () => {
  const outcome = (revision?: Record<string, unknown>) =>
    publishResourceActivitySchema.safeParse({ key: "handin", kind: "implementation", body: "Done", revision }).success;
  expect(outcome()).toBe(true);
  expect(outcome({ workspaceId: "ws", sessionId: "session", headSha: "a".repeat(40), revision: 1 })).toBe(true);
  expect(outcome({ workspaceId: "ws", sessionId: "session", headSha: "export-1", revision: 1 })).toBe(false);
});
