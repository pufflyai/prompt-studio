import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { putTicket } from "../data/ticket-context.fixture";
import { readAdversarialReviewCommand, startAdversarialReviewCommand } from "./adversarial-review";
import { makeCommandArgs } from "./command-context.fixture";

const harness = { harnessId: "codex", model: "example-model", params: { effort: "high" } };
const timestamp = "2026-08-18T09:00:00.000Z";

const setup = async (
  settings: Record<string, unknown>,
  status = "in_progress",
  content = "Return 0 when a < 1 & b > 2. Keep {{braces}}.",
) => {
  const storage = createMemoryStorage();
  await putTicket(storage, {
    id: "ticket-1",
    shorthand: "PS-1",
    title: "Ticket",
    content,
    statusId: "in-progress",
    tags: {},
    archived: false,
    sortOrder: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  await putTicket(storage, {
    id: "ticket-2",
    shorthand: "PS-2",
    title: "Linked ticket",
    content: "",
    statusId: "in-progress",
    tags: {},
    archived: false,
    sortOrder: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  const creates: unknown[] = [];
  const stopped: string[] = [];
  const start = (params: { ticket: string; workspaceId: string; base?: string }) =>
    startAdversarialReviewCommand.run(
      ...makeCommandArgs({
        storage,
        params,
        overrides: {
          settings: { all: async () => settings },
          packageFiles: {
            readText: (path: string) => Bun.file(resolve(import.meta.dir, "../..", path)).text(),
          } as never,
          workspaces: {
            get: async (id: string) => (id === "workspace-1" ? { id, project_id: "proj-1" } : null),
            query: async ({ anchors }: { anchors: { id: string }[] }) => ({
              items: anchors.some(({ id }) => id === "ticket-1") ? [{ id: "workspace-1" }] : [],
              nextCursor: null,
            }),
          } as never,
          sessions: {
            create: async (input: unknown) => {
              creates.push(input);
              return { id: "review-session", status };
            },
            stop: async (id: string) => stopped.push(id),
          } as never,
        },
      }),
    );
  return { start, creates, stopped };
};

const chosen = { "implementation.reviewHarness": harness };

test("starts a fresh ticket reviewer with the chosen model and comparison commit", async () => {
  const { start, creates } = await setup(chosen);
  expect(await start({ ticket: "PS-1", workspaceId: "workspace-1", base: "a".repeat(40) })).toEqual({
    sessionId: "review-session",
  });
  expect(creates).toEqual([
    expect.objectContaining({
      harness,
      workspaceId: "workspace-1",
      prompt: expect.stringContaining(`comparison commit ${"a".repeat(40)}`),
      anchors: [expect.objectContaining({ type: "ticket", id: "ticket-1" })],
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

test("reviews a title-only ticket in a project folder", async () => {
  const { start, creates } = await setup(chosen, "in_progress", "");
  await start({ ticket: "PS-1", workspaceId: "workspace-1" });
  expect(creates).toEqual([expect.objectContaining({ prompt: expect.stringContaining("the current project files") })]);
});

test.each([
  {},
  { "implementation.reviewHarness": { harnessId: "" } },
])("leaves the model to the Runtime default when none is selected: %j", async (settings) => {
  const { start, creates } = await setup(settings);
  await start({ ticket: "PS-1", workspaceId: "workspace-1" });
  expect(creates).toEqual([expect.objectContaining({ workspaceId: "workspace-1", harness: undefined })]);
});

test("stops a reviewer when the implementation is using the last session slot", async () => {
  const { start, stopped } = await setup(chosen, "queued");
  await expect(start({ ticket: "PS-1", workspaceId: "workspace-1" })).rejects.toThrow("all session slots are in use");
  expect(stopped).toEqual(["review-session"]);
});

test("rejects a workspace outside the ticket", async () => {
  const { start, creates } = await setup(chosen);
  await expect(start({ ticket: "PS-1", workspaceId: "unrelated" })).rejects.toThrow("workspace must belong");
  await expect(start({ ticket: "PS-2", workspaceId: "workspace-1" })).rejects.toThrow("linked to this ticket");
  expect(creates).toHaveLength(0);
});

const read = (status: string, type = "ticket", purpose: string | null = "adversarial-review", withFollowup = false) =>
  readAdversarialReviewCommand.run(
    ...makeCommandArgs({
      storage: createMemoryStorage(),
      params: { sessionId: "review-session" },
      overrides: {
        sessions: {
          get: async () => ({
            id: "review-session",
            status,
            anchors_json: [{ type, id: "review-1", metadata: { purpose } }],
          }),
          getConversation: async () => ({
            session: { status },
            messages: [
              { id: "1", role: "user", parts: [{ type: "text", text: "Review" }] },
              { id: "2", role: "assistant", parts: [{ type: "text", text: "Reading files" }] },
              { id: "3", role: "assistant", parts: [{ type: "text", text: "Critical: a.ts:1" }] },
              ...(withFollowup
                ? [
                    { id: "4", role: "user", parts: [] },
                    { id: "5", role: "assistant", parts: [{ type: "text", text: "Follow-up" }] },
                  ]
                : []),
            ],
          }),
        } as never,
      },
    }),
  );

test("returns the reviewer's final reply only after it completes", async () => {
  expect(await read("in_progress")).toEqual({ status: "in_progress", finished: false, findings: null });
  expect(await read("completed")).toEqual({ status: "completed", finished: true, findings: "Critical: a.ts:1" });
  expect(await read("completed", "planner-review", "adversarial")).toEqual({
    status: "completed",
    finished: true,
    findings: "Critical: a.ts:1",
  });
});

test("a review that stops early has no findings", async () => {
  expect(await read("failed")).toEqual({ status: "failed", finished: true, findings: null });
});

test("reads only review sessions", async () => {
  await expect(read("completed", "session")).rejects.toThrow("not an adversarial review");
  await expect(read("completed", "ticket", null)).rejects.toThrow("not an adversarial review");
});

test("later messages do not replace the first review findings", async () => {
  expect(await read("completed", "ticket", "adversarial-review", true)).toEqual({
    status: "completed",
    finished: true,
    findings: "Critical: a.ts:1",
  });
});

test("a missing reviewer profile never starts a review with the Runtime default", async () => {
  const { start, creates } = await setup({ "implementation.reviewHarness": { profileId: "lost" } });
  await expect(start({ ticket: "PS-1", workspaceId: "workspace-1" })).rejects.toThrow(/profile/i);
  expect(creates).toHaveLength(0);
});
