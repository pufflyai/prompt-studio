import { isDeepStrictEqual } from "node:util";
import { ancestors, flatten, valueAt } from "../core/paths";
import { matchesText } from "../core/text";
import type { Change, RecordState } from "../core/types";
import type { CommitBatch, PendingEntry } from "../store/types";
import { coversImportedText } from "./converted-text";
import { refuseOnConflict } from "./ordered-policy";
import type { PageRecord } from "./state";

export interface DivergentBase {
  local: RecordState;
  peer: PageRecord;
}

// A converted canonical value stays fixed under optimistic edits. No peer can supply
// the legacy base, and neither a missing row nor an arbitrary local revision proves it.
export const verifiedBase = (local: RecordState) =>
  !local.deleted &&
  local.rev === 0 &&
  Object.values(local.stamps).every(([pos, author]) => pos === 0 && author === "legacy") &&
  Object.keys(flatten(local.val)).every((path) => Object.hasOwn(local.stamps, path));

const relatedText = ({ local, peer }: DivergentBase, path: string) => {
  const required = local.texts?.[path];
  const have = peer.texts?.[path];
  const original = valueAt(local.val, path);
  const remote = valueAt(peer.val, path);
  return (
    !!required &&
    !!have &&
    typeof original === "string" &&
    typeof remote === "string" &&
    matchesText(required, original) &&
    matchesText(have, remote) &&
    coversImportedText(have, required)
  );
};

type Dropped = { id: string; path: string }[];

const reconcileChange = (base: DivergentBase, change: Change, dropped: Dropped) => {
  const { local, peer } = base;
  const { id, kind } = change;
  const drop = (path: string) => {
    dropped.push({ id, path });
    return false;
  };
  if (peer.deleted || change.del) {
    drop("#del");
    return;
  }
  // An absent child is not safe to write if doing so would overwrite a new scalar parent.
  const before = flatten(local.val);
  const after = flatten(peer.val);
  const unchanged = (path: string) =>
    (isDeepStrictEqual(valueAt(local.val, path), valueAt(peer.val, path)) &&
      ancestors(path).every((parent) => isDeepStrictEqual(before[parent], after[parent]))) ||
    drop(path);
  const set = Object.entries(change.set ?? {}).filter(([path]) => unchanged(path));
  const unset = change.unset?.filter(unchanged);
  const text = Object.entries(change.text ?? {}).filter(([path]) => relatedText(base, path) || drop(path));
  if (!set.length && !unset?.length && !text.length) return;
  const next: Change = { id, kind };
  if (set.length) next.set = Object.fromEntries(set);
  if (unset?.length) next.unset = unset;
  if (text.length) next.text = Object.fromEntries(text);
  return next;
};

export const reconcilePending = (pending: PendingEntry[], bases: Map<string, DivergentBase>) => {
  const queue: PendingEntry[] = [];
  const outcomes: NonNullable<CommitBatch["outcomes"]> = [];
  for (const entry of pending) {
    const { save } = entry;
    const dropped: Dropped = [];
    const changes: Change[] = [];
    for (const change of save.changes) {
      const base = bases.get(change.id);
      const next = base ? reconcileChange(base, change, dropped) : change;
      if (next) changes.push(next);
    }
    if (!dropped.length) {
      queue.push(entry);
      continue;
    }
    if (save.supersedes?.length) return false;
    if (refuseOnConflict(save)) {
      outcomes.push({ save: save.id, status: "refused", detail: { status: "refused", conflicts: dropped, save } });
    } else if (!changes.length) {
      outcomes.push({ save: save.id, status: "synced", detail: { status: "synced", dropped, save } });
    } else {
      // Keep the full authored draft locally through assignment, restart and final delivery.
      outcomes.push({ save: save.id, status: "authored", detail: { legacyDropped: dropped, save } });
      queue.push({ save: { ...save, changes }, batch: null });
    }
  }
  return { queue, outcomes };
};
