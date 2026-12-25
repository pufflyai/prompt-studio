import { describe, expect, test } from "bun:test";
import type { QueuedFollowUp } from "./message-types";
import {
  moveQueuedFollowUp,
  queueMoveDistance,
  reorderQueuedFollowUp,
  resolveQueuedFollowUp,
} from "./queued-follow-up-list-state";

const queuedItems: QueuedFollowUp[] = [
  { id: "queued-1", prompt: "First" },
  { id: "queued-2", prompt: "Second" },
  { id: "queued-3", prompt: "Third" },
];

describe("moveQueuedFollowUp", () => {
  test("moves a queued follow-up by one slot", () => {
    expect(moveQueuedFollowUp(queuedItems, "queued-2", "up").map((item) => item.id)).toEqual([
      "queued-2",
      "queued-1",
      "queued-3",
    ]);
    expect(moveQueuedFollowUp(queuedItems, "queued-2", "down").map((item) => item.id)).toEqual([
      "queued-1",
      "queued-3",
      "queued-2",
    ]);
  });

  test("keeps boundary and missing items in place", () => {
    expect(moveQueuedFollowUp(queuedItems, "queued-1", "up")).toEqual(queuedItems);
    expect(moveQueuedFollowUp(queuedItems, "queued-3", "down")).toEqual(queuedItems);
    expect(moveQueuedFollowUp(queuedItems, "missing", "up")).toEqual(queuedItems);
  });

  test("moves a queued follow-up by multiple slots", () => {
    expect(moveQueuedFollowUp(queuedItems, "queued-1", "down", 2).map((item) => item.id)).toEqual([
      "queued-2",
      "queued-3",
      "queued-1",
    ]);
  });
});

describe("reorderQueuedFollowUp", () => {
  test("moves a queued follow-up to a target index", () => {
    expect(reorderQueuedFollowUp(queuedItems, "queued-1", 2).map((item) => item.id)).toEqual([
      "queued-2",
      "queued-3",
      "queued-1",
    ]);
    expect(reorderQueuedFollowUp(queuedItems, "queued-3", 0).map((item) => item.id)).toEqual([
      "queued-3",
      "queued-1",
      "queued-2",
    ]);
  });

  test("keeps missing and same-index items in place", () => {
    expect(reorderQueuedFollowUp(queuedItems, "missing", 1)).toEqual(queuedItems);
    expect(reorderQueuedFollowUp(queuedItems, "queued-2", 1)).toEqual(queuedItems);
  });
});

test("a drop follows the same request to its new slot when a previous reorder is acknowledged", () => {
  const original = { id: "slot-1", prompt: "First", revision: "first-revision" };
  const moved = { ...original, id: "slot-2" };
  const current = [{ id: "slot-1", prompt: "Second", revision: "second-revision" }, moved];
  expect(resolveQueuedFollowUp(current, original)).toBe(moved);
  expect(resolveQueuedFollowUp(current, { ...original, revision: "stale" })).toBeUndefined();
});

test("a drop cannot select a queued request that acquired new input after the drag started", () => {
  const original = { id: "slot-2", prompt: "Second", revision: "original" };
  const projected = { ...original, prompt: "First\n\nSecond" };
  expect(resolveQueuedFollowUp([projected], original)).toBeUndefined();
  expect(resolveQueuedFollowUp([projected], projected)).toBe(projected);
});

test("a held delivery between requests cannot create a reorder opportunity", () => {
  const [a, b, c] = queuedItems;
  const items = [a!, { ...b!, steeringDelivery: { id: "held", runStartedAt: "now" } }, c!];
  expect(queueMoveDistance(items, a!.id, c!.id, "before")).toBe(0);
  expect(queueMoveDistance(items, a!.id, c!.id, "after")).toBe(1);
  expect(queueMoveDistance(items, c!.id, b!.id, "before")).toBe(0);
});
