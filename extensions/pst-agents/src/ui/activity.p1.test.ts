import { expect, test } from "bun:test";
import type { ActivityTurn } from "./activity-view";
import { groupThreads, type PendingMessage, withPending } from "./model";
import { activityStatus } from "./status";

test("threads stay in the order they started when an earlier one gets a reply", () => {
  const root = { id: "a", threadId: "a", threadCreatedAt: "2026-01-01T00:00:00.000Z" },
    other = { id: "b", threadId: "b", threadCreatedAt: "2026-01-02T00:00:00.000Z" },
    reply = { ...root, id: "c" };
  expect(groupThreads([root, other, reply])).toEqual([[root, reply], [other]]);
  // The thread's first message can be on an older page that has not loaded yet.
  expect(groupThreads([other, reply])).toEqual([[reply], [other]]);
});
test("a message being sent shows last in its thread until Activity has the saved one", () => {
  const saved = (id: string, threadId: string, day: string) =>
    ({ id, threadId, threadCreatedAt: `2026-01-${day}T00:00:00.000Z` }) as ActivityTurn;
  const items = [saved("a", "a", "01"), saved("b", "b", "02")];
  const message = (id: string, threadId?: string) => ({
    key: `key-${id}`,
    id,
    requestKey: id,
    draft: id,
    threadId,
    prompt: id,
    files: [],
    // This device's clock is behind the one that saved the threads.
    createdAt: Date.parse("2025-12-31T00:00:00.000Z"),
  });
  const shown = (pending: ReturnType<typeof message>[], queryThread?: string) =>
    groupThreads(withPending(items, pending, queryThread)).map((turns) => turns.map((turn) => turn.id));

  expect(shown([message("reply", "a"), message("new"), message("newer")])).toEqual([
    ["a", "reply"],
    ["b"],
    ["new"],
    ["newer"],
  ]);
  expect(shown([message("b")])).toEqual([["a"], ["b"]]);
  // A thread view shows only replies to that thread.
  expect(shown([message("new"), message("other", "c")], "a")).toEqual([["a"], ["b"]]);

  // The run is saved before its session accepts it, so the saved copy can arrive first or outlive a failure.
  const unconfirmed = [items[0], { ...items[1], status: "receipt-unavailable", needsResolution: true }];
  const [, sending] = withPending(unconfirmed, [message("b")]);
  expect(sending).toMatchObject({ status: "submitting", needsResolution: false, sendKey: "key-b" });
  const [, failed, ...rest] = withPending(unconfirmed, [{ ...message("b"), error: "Offline" }]);
  expect(failed).toMatchObject({ unsent: "Offline", sendKey: "key-b" });
  expect(rest).toEqual([]);

  // Editing takes the message back, so it must not have arrived and its thread must still have a field.
  const canEdit = (thread: ActivityTurn, pending: PendingMessage) =>
    withPending([thread], [{ ...pending, error: "Offline" }]).find((turn) => turn.sendKey)?.canEdit;
  expect(failed.canEdit).toBe(false);
  expect(canEdit({ ...items[1], status: "refused" }, message("b"))).toBe(true);
  expect(canEdit(items[0], message("new"))).toBe(true);
  expect(canEdit(items[0], { ...message("new"), uncertain: true })).toBe(false);
  expect(canEdit(items[0], message("reply", "a"))).toBe(false);
  expect(canEdit({ ...items[0], canReply: true }, message("reply", "a"))).toBe(true);
});

test("active requests identify the agent that is typing", () => {
  const t = (_: string, fallback?: string, args?: Record<string, unknown>) =>
    fallback?.replace("{{name}}", String(args?.name)) ?? "";
  expect(activityStatus("running", t, "Reviewer")).toBe("Reviewer is typing");
  expect(activityStatus("in_progress", t, "Supervisor")).toBe("Supervisor is typing");
  expect(activityStatus("queued", t, "Reviewer")).toBe("Queued");
});
