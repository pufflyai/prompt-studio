import type { QueuedFollowUp } from "./message-types";

export type QueuedEditIdentity = { item: QueuedFollowUp; key: string };

export const reconcileQueuedEditIdentities = (items: QueuedFollowUp[], previous: QueuedEditIdentity[]) => {
  const previousBySlot = new Map(previous.map((entry) => [entry.item.id, entry]));
  const previousByRevision = new Map<string, QueuedEditIdentity | undefined>();
  for (const entry of previous) {
    const revision = entry.item.revision;
    if (revision) previousByRevision.set(revision, previousByRevision.has(revision) ? undefined : entry);
  }
  const matched = items.map((item) => {
    const formerSlot = previousBySlot.get(item.id);
    if (formerSlot?.item.revision === item.revision) return formerSlot;
    return item.revision ? previousByRevision.get(item.revision) : undefined;
  });
  const used = new Set(matched.flatMap((entry) => (entry ? [entry.key] : [])));
  const changedSlots = items.filter((item, index) => !matched[index] && previousBySlot.has(item.id));

  return items.map((item, index): QueuedEditIdentity => {
    const formerSlot = previousBySlot.get(item.id);
    // One new revision in an occupied slot can be reselected as an edit. When several
    // slots changed at once, an older host may have reassigned all their revisions.
    const changed = changedSlots.length === 1 && formerSlot && !used.has(formerSlot.key) ? formerSlot : undefined;
    const key =
      matched[index]?.key ?? changed?.key ?? (item.revision ? `revision:${item.revision}` : `item:${item.id}`);
    return { item, key };
  });
};
