import type { Save } from "../core/types";
import type { Store } from "../store/store";
import type { CommitBatch, PendingEntry } from "../store/types";
import type { SaveOutcome } from "./state";

export const retainedOutcome = (store: Store, id: string) => {
  const stored = store.outcome(id);
  if (!stored || (stored.status !== "synced" && stored.status !== "refused")) return undefined;
  return stored.detail as SaveOutcome;
};

/** Delivery counters prove acceptance by the relay, not application of an atomic save. */
export const unconfirmedOutcomes = (store: Store, settled: PendingEntry[]) => {
  const drafts = new Map<string, Save>();
  for (const entry of settled) {
    const draft = { ...entry.save, supersedes: undefined };
    for (const id of [entry.save.id, ...(entry.save.supersedes ?? [])]) {
      drafts.delete(id);
      drafts.set(id, draft);
      if (drafts.size > 10000) drafts.delete(drafts.keys().next().value!);
    }
  }
  const outcomes: NonNullable<CommitBatch["outcomes"]> = [];
  for (const [id, save] of drafts) {
    if (!retainedOutcome(store, id))
      outcomes.push({ save: id, status: "unconfirmed", detail: { status: "unconfirmed", save } });
  }
  return outcomes;
};
