import type { Save } from "../core/types";
import { planLocalAuthor } from "../engine/local-author";
import { pendingIndex } from "../engine/state";
import type { StoreReadView } from "../store/store";
import type { PendingEntry } from "../store/types";
import type { NativeFieldBinding } from "./binding";
import type { nativeCoalescingCandidate } from "./coalescing";

/** Ordinary Core completion runs over the exact queue that a certified replacement will publish. */
export const completeNativeSave = (
  read: StoreReadView,
  device: string,
  pending: PendingEntry[],
  original: Save,
  binding: NativeFieldBinding,
  raw: string,
  candidate?: NonNullable<ReturnType<typeof nativeCoalescingCandidate>>,
) => {
  const changes = structuredClone(original.changes);
  changes.find((change) => change.id === binding.itemId && change.kind === binding.kind)!.text![binding.path] = raw;
  const queue = candidate ? pending.filter((entry) => entry.save.id !== candidate.previous.save.id) : pending;
  const authored = planLocalAuthor(read, device, queue, changes, {
    id: original.id,
    at: original.at,
    base: original.base,
    conditional: original.conditional,
    actor: original.actor,
  });
  if (!candidate) return authored;
  const save = { ...authored.save, supersedes: candidate.save.supersedes };
  const next = [...queue, { save, batch: null }];
  return { ...authored, save, next, index: pendingIndex(next.map((entry) => entry.save)) };
};
