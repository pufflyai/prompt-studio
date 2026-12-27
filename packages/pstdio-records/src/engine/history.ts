import type { Save } from "../core/types";
import { readNative } from "../native/metadata";
import type { Store } from "../store/store";
import type { CommitBatch, PendingEntry } from "../store/types";
import type { SaveOutcome } from "./state";

export const settleReplicaOutcomes = (
  outcomes: Map<string, SaveOutcome | undefined>,
  waiters: Map<string, Set<(outcome: SaveOutcome | undefined) => void>>,
  cached: Map<string, SaveOutcome>,
) => {
  for (const [id, outcome] of outcomes) {
    for (const waiter of waiters.get(id) ?? []) waiter(outcome);
    waiters.delete(id);
  }
  while (cached.size > 10000) cached.delete(cached.keys().next().value!);
};

export const retainedOutcome = (store: Pick<Store, "outcome">, id: string) => {
  const stored = store.outcome(id);
  if (!stored || (stored.status !== "synced" && stored.status !== "refused")) return undefined;
  return stored.detail as SaveOutcome;
};

export const authoredDraft = (stored: ReturnType<Store["outcome"]>) => {
  if (stored?.status === "authored") return (stored.detail as { save?: Save }).save;
};

export const partialDraft = (stored: ReturnType<Store["outcome"]>) => {
  if (stored?.status !== "authored") return;
  const detail = stored.detail as { legacyDropped?: SaveOutcome["dropped"]; save?: Save };
  if (detail.legacyDropped?.length && detail.save) return { save: detail.save, dropped: detail.legacyDropped };
};

/** Delivery counters prove acceptance by the relay, not application of an atomic save. */
export const unconfirmedOutcomes = (store: Pick<Store, "outcome" | "staged">, settled: PendingEntry[]) => {
  const drafts = new Map<string, { save: Save; native: boolean }>();
  for (const entry of settled) {
    const draft = { ...entry.save, supersedes: undefined };
    const native = !!readNative(store, "native-carrier", entry.save.id, entry.save.id);
    for (const id of [entry.save.id, ...(entry.save.supersedes ?? [])]) {
      drafts.delete(id);
      drafts.set(id, { save: authoredDraft(store.outcome(id)) ?? draft, native });
      if (drafts.size > 10000) drafts.delete(drafts.keys().next().value!);
    }
  }
  const outcomes: NonNullable<CommitBatch["outcomes"]> = [];
  for (const [id, { save, native }] of drafts) {
    if (!retainedOutcome(store, id))
      outcomes.push({ save: id, status: "unconfirmed", detail: { status: "unconfirmed", ...(!native && { save }) } });
  }
  return outcomes;
};
