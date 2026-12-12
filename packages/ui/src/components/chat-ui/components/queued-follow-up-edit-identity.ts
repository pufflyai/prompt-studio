import type { QueuedFollowUp } from "./message-types";

export type QueuedEditIdentity = { item: QueuedFollowUp; key: string };

export const reconcileQueuedEditIdentities = (items: QueuedFollowUp[], previous: QueuedEditIdentity[]) => {
  const previousBySlot = new Map(previous.map((entry) => [entry.item.id, entry]));
  const previousByRevision = new Map<string, QueuedEditIdentity | undefined>();
  for (const entry of previous) {
    const revision = entry.item.revision;
    if (revision) previousByRevision.set(revision, previousByRevision.has(revision) ? undefined : entry);
  }
  const occurrences = new Map<string, number>();
  for (const { revision } of items) {
    if (revision) occurrences.set(revision, (occurrences.get(revision) ?? 0) + 1);
  }
  const matched = items.map((item) => {
    const formerSlot = previousBySlot.get(item.id);
    if (formerSlot?.item.revision === item.revision) return formerSlot;
    return item.revision && occurrences.get(item.revision) === 1 ? previousByRevision.get(item.revision) : undefined;
  });
  const used = new Set(matched.flatMap((entry) => (entry ? [entry.key] : [])));
  const changedSlots = items.filter((item, index) => !matched[index] && previousBySlot.has(item.id));
  const singleEdit = items.length === previous.length && used.size === previous.length - 1 && changedSlots.length === 1;

  return items.map((item, index): QueuedEditIdentity => {
    const formerSlot = previousBySlot.get(item.id);
    // Keep an edit through a stale revision only when the rest of the queue is accounted for.
    // A snapshot can coalesce a reorder and removal, or an older host can replace several revisions.
    const changed = singleEdit && formerSlot && !used.has(formerSlot.key) ? formerSlot : undefined;
    const key = matched[index]?.key ?? changed?.key ?? JSON.stringify([item.id, item.revision]);
    return { item, key };
  });
};
