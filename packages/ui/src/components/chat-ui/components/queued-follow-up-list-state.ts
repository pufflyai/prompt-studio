import type { QueuedFollowUp } from "./message-types";

export type QueuedFollowUpMoveDirection = "up" | "down";

// Only saved, movable requests count toward the distance for both preview and release.
export const queueMoveDistance = (items: QueuedFollowUp[], sourceId: string, targetId: string, edge: string) => {
  const eligible = items.filter((item) => !item.sending && !item.steeringDelivery);
  const start = eligible.findIndex((item) => item.id === sourceId);
  const end = eligible.findIndex((item) => item.id === targetId);
  if (start < 0 || end < 0 || start === end) return 0;
  const insertion = end + Number(edge === "after");
  return insertion - Number(start < insertion) - start;
};

export const moveQueuedFollowUp = (
  items: QueuedFollowUp[],
  itemId: string,
  direction: QueuedFollowUpMoveDirection,
  steps = 1,
) => {
  let nextItems = items;

  for (let step = 0; step < steps; step += 1) {
    const movedItems = moveQueuedFollowUpOneSlot(nextItems, itemId, direction);
    if (movedItems === nextItems) return nextItems;
    nextItems = movedItems;
  }

  return nextItems;
};

const moveQueuedFollowUpOneSlot = (items: QueuedFollowUp[], itemId: string, direction: QueuedFollowUpMoveDirection) => {
  const currentIndex = items.findIndex((item) => item.id === itemId);
  if (currentIndex === -1) return items;

  const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
  if (targetIndex < 0 || targetIndex >= items.length) return items;

  const nextItems = [...items];
  const currentItem = nextItems[currentIndex]!;
  nextItems[currentIndex] = nextItems[targetIndex]!;
  nextItems[targetIndex] = currentItem;
  return nextItems;
};

export const reorderQueuedFollowUp = (items: QueuedFollowUp[], itemId: string, targetIndex: number) => {
  const currentIndex = items.findIndex((item) => item.id === itemId);
  if (currentIndex === -1 || currentIndex === targetIndex) return items;
  if (targetIndex < 0 || targetIndex >= items.length) return items;

  const direction: QueuedFollowUpMoveDirection = targetIndex < currentIndex ? "up" : "down";
  return moveQueuedFollowUp(items, itemId, direction, Math.abs(targetIndex - currentIndex));
};

export const queuedFollowUpSettingsKey = (item: QueuedFollowUp) =>
  JSON.stringify([item.model, Object.entries(item.params ?? {}).sort(([a], [b]) => a.localeCompare(b))]);

const sameCapturedInput = (current: QueuedFollowUp, captured: QueuedFollowUp) => {
  const actual = current.attachments ?? [];
  const expected = captured.attachments ?? [];
  return (
    current.prompt === captured.prompt &&
    queuedFollowUpSettingsKey(current) === queuedFollowUpSettingsKey(captured) &&
    actual.length === expected.length &&
    actual.every((file, index) => file.id === expected[index]?.id)
  );
};

export const resolveQueuedFollowUp = (items: QueuedFollowUp[], item: QueuedFollowUp) => {
  const exact = items.find((candidate) => candidate.id === item.id && candidate.revision === item.revision);
  if (exact) return sameCapturedInput(exact, item) ? exact : undefined;
  if (!item.revision) return undefined;
  // Reordering preserves the request revision and can assign it to another slot.
  const [moved, duplicate] = items.filter((candidate) => candidate.revision === item.revision);
  return moved && !duplicate && sameCapturedInput(moved, item) ? moved : undefined;
};
