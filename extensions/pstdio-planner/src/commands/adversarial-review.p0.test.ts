import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { putAttempt } from "../data/attempt-storage";
import { putTicket } from "../data/ticket-context.fixture";
import { readAdversarialReviewCommand, startAdversarialReviewCommand } from "./adversarial-review";
import { makeCommandArgs } from "./command-context.fixture";

const harness = { harnessId: "codex", model: "example-model", params: { effort: "high" } };
const timestamp = "2026-08-18T09:00:00.000Z";

const setup = async (settings: Record<string, unknown>, folder = false) => {
  const storage = createMemoryStorage();
  await putTicket(storage, {
    id: "ticket-1",
    shorthand: "PS-1",
    title: "Ticket",
    content: "Return 0 when a < 1 & b > 2. Keep {{braces}}.",
    statusId: "in-progress",
    tags: {},
    archived: false,
    sortOrder: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  await putAttempt(storage, {
    schemaVersion: 2,
    ...(folder ? { id: "attempt-1" } : {}),
    workspaceId: "workspace-1",
    workspaceShorthand: "PS-1_A1",
    ticketId: "ticket-1",
    ticketShorthand: "PS-1",
    implementationSessionId: "implementation-1",
    base: folder ? null : { workspaceId: null, headSha: "base-sha" },
    revisions: [],
    implementationDisconnectRetries: 0,
    reviewDisconnectRetries: 0,
    blocker: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  const creates: unknown[] = [];
  const start = (params: { ticket: string; workspaceId: string; attemptId?: string }) =>
    startAdversarialReviewCommand.run(
      ...makeCommandArgs({
        storage,
        params,
        overrides: {
          settings: { all: async () => settings },
          packageFiles: {
            readText: (path: string) => Bun.file(resolve(import.meta.dir, "../..", path)).text(),
          } as never,
          sessions: {
            create: async (input: unknown) => {
              creates.push(input);
              return { id: "review-session" };
            },
          } as never,
        },
      }),
    );
  return { start, creates };
};

const chosen = { "implementation.reviewHarness": harness };

test("starts the reviewer with the chosen model before any revision is submitted", async () => {
  const { start, creates } = await setup(chosen);
  expect(await start({ ticket: "PS-1", workspaceId: "workspace-1" })).toEqual({ sessionId: "review-session" });
  expect(creates).toEqual([
    expect.objectContaining({
      harness,
      workspaceId: "workspace-1",
      originalSessionId: "implementation-1",
      anchors: expect.arrayContaining([
        expect.objectContaining({ type: "planner-review" }),
        expect.objectContaining({ type: "planner-attempt", id: "workspace-1" }),
      ]),
    }),
  ]);
});

test("gives the reviewer the exact ticket text, so the review does not depend on CLI access", async () => {
  const { start, creates } = await setup(chosen);
  await start({ ticket: "PS-1", workspaceId: "workspace-1" });
  expect(creates).toEqual([
    expect.objectContaining({ prompt: expect.stringContaining("Return 0 when a < 1 & b > 2. Keep {{braces}}.") }),
  ]);
});

test("reviews folder attempts, which have no commits", async () => {
  const { start, creates } = await setup(chosen, true);
  await start({ ticket: "PS-1", workspaceId: "workspace-1", attemptId: "attempt-1" });
  expect(creates).toHaveLength(1);
});

test("reviews workspaces without a managed attempt", async () => {
  const { start, creates } = await setup(chosen);
  await start({ ticket: "PS-1", workspaceId: "workspace-2" });
  expect(creates).toEqual([expect.objectContaining({ workspaceId: "workspace-2", harness })]);
});

test.each([
  {},
  { "implementation.reviewHarness": { harnessId: "" } },
])("leaves the model to the Runtime default when none is selected: %j", async (settings) => {
  const { start, creates } = await setup(settings);
  await start({ ticket: "PS-1", workspaceId: "workspace-1" });
  expect(creates).toEqual([expect.objectContaining({ workspaceId: "workspace-1", harness: undefined })]);
});

const read = (status: string, type = "planner-review") =>
  readAdversarialReviewCommand.run(
    ...makeCommandArgs({
      storage: createMemoryStorage(),
      params: { sessionId: "review-session" },
      overrides: {
        sessions: {
          get: async () => ({ id: "review-session", status, anchors_json: [{ type, id: "review-1" }] }),
          getConversation: async () => ({
            session: {},
            messages: [
              { id: "1", role: "user", parts: [{ type: "text", text: "Review" }] },
              { id: "2", role: "assistant", parts: [{ type: "text", text: "Reading files" }] },
              { id: "3", role: "assistant", parts: [{ type: "text", text: "Critical: a.ts:1" }] },
            ],
          }),
        } as never,
      },
    }),
  );

test("returns the reviewer's final reply only after it completes", async () => {
  expect(await read("in_progress")).toEqual({ status: "in_progress", finished: false, findings: null });
  expect(await read("completed")).toEqual({ status: "completed", finished: true, findings: "Critical: a.ts:1" });
});

test("a review that stops early has no findings", async () => {
  expect(await read("failed")).toEqual({ status: "failed", finished: true, findings: null });
});

test("reads only review sessions", async () => {
  await expect(read("completed", "planner-attempt")).rejects.toThrow("not an adversarial review");
});
