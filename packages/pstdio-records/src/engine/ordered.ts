import { bucketOf } from "../core/ids";
import { checkLimits, StorageLimitError, validateChanges } from "../core/limits";
import { applyCanonical, conflicts } from "../core/merge";
import { type OrderedBatch, POS_SLOTS, pos, type RecordState, type Save } from "../core/types";
import type { Store } from "../store/store";
import { BUCKETS, type Meta, type PendingEntry } from "../store/types";
import { canonicalOf, pendingIndex, type SaveOutcome, visible } from "./state";

const applySave = (save: Save, position: number, canon: Map<string, RecordState | undefined>, dirty: Set<number>) => {
  const outcome: SaveOutcome = { status: "synced" };
  if (save.conditional) {
    const hits = save.changes.flatMap((change) =>
      conflicts(canon.get(change.id), change, save).map((path) => ({ id: change.id, path })),
    );
    if (hits.length) {
      const refused: SaveOutcome = { status: "refused", conflicts: hits };
      return refused;
    }
  }
  const next = new Map<string, RecordState | undefined>();
  const changed: string[] = [];
  for (const change of save.changes) {
    const before = next.has(change.id) ? next.get(change.id) : canon.get(change.id);
    if (before && before.kind !== change.kind) throw new Error(`Record kind cannot change: ${change.id}`);
    const result = applyCanonical(before, change, save, position);
    next.set(change.id, result.state);
    if (result.changed) changed.push(change.id);
    if (result.dropped.length) {
      outcome.dropped ??= [];
      outcome.dropped.push(...result.dropped.map((path) => ({ id: change.id, path })));
    }
  }
  try {
    checkLimits(next.values());
  } catch (error) {
    if (!(error instanceof StorageLimitError)) throw error;
    const refused: SaveOutcome = { status: "refused", code: error.code };
    return refused;
  }
  for (const [id, record] of next) canon.set(id, record);
  for (const id of changed) dirty.add(bucketOf(id, BUCKETS));
  return outcome;
};

interface OrderedContext {
  store: Store;
  device: string;
  canon: Map<string, RecordState | undefined>;
  keys: Map<string, string>;
  dirty: Set<number>;
  outcomes: Map<string, SaveOutcome>;
  durableOutcomes: { save: string; status: string; detail: unknown }[];
}

const applyBatch = (context: OrderedContext, batch: OrderedBatch) => {
  for (const [index, save] of batch.saves.entries()) {
    validateChanges(save.changes, context.store.schema, false);
    for (const change of save.changes) {
      context.keys.set(change.id, change.kind);
      if (!context.canon.has(change.id)) context.canon.set(change.id, canonicalOf(context.store.get(change.id)));
    }
    const outcome = applySave(save, pos(batch.seq, index), context.canon, context.dirty);
    if (save.device !== context.device) continue;
    for (const id of [save.id, ...(save.supersedes ?? [])]) {
      context.outcomes.set(id, outcome);
      if (outcome.status === "refused" || outcome.dropped?.length) {
        context.durableOutcomes.push({ save: id, status: outcome.status, detail: { ...outcome, save } });
      }
    }
  }
};

const validateBatch = (batch: OrderedBatch, sequence: number) => {
  if (!Number.isSafeInteger(batch.seq) || batch.seq !== sequence + 1)
    throw new Error("Ordered batches must be contiguous");
  if (!Number.isSafeInteger(batch.counter) || batch.counter < 1 || batch.saves.length >= POS_SLOTS)
    throw new Error("Invalid ordered batch");
  for (const save of batch.saves) {
    if (save.device !== batch.device) throw new Error("Batch and save devices differ");
  }
};

/** Pure planning: a failed SQLite commit cannot poison the replica's in-memory queue. */
export const planBatches = (
  store: Store,
  device: string,
  input: OrderedBatch[],
  pending: PendingEntry[],
  extraMeta: Partial<Meta>,
) => {
  const meta = store.meta();
  const batches = input.filter((batch) => batch.seq > meta.appliedSeq);
  if (!batches.length) return undefined;
  const canon = new Map<string, RecordState | undefined>();
  const keys = new Map<string, string>();
  const devices = { ...meta.devices };
  const dirty = new Set(meta.dirty);
  const outcomes = new Map<string, SaveOutcome>();
  const durableOutcomes: { save: string; status: string; detail: unknown }[] = [];
  let sequence = meta.appliedSeq;
  let position = meta.appliedPos;
  for (const batch of batches) {
    validateBatch(batch, sequence);
    sequence = batch.seq;
    position = pos(batch.seq, Math.max(0, batch.saves.length - 1));
    // A compacted relay may accept the same counter again under a fresh sequence.
    if (batch.counter <= (devices[batch.device] ?? 0)) continue;
    devices[batch.device] = batch.counter;
    applyBatch({ store, device, canon, keys, dirty, outcomes, durableOutcomes }, batch);
  }
  const remaining = pending.filter((entry) => !outcomes.has(entry.save.id));
  const byRecord = pendingIndex(remaining.map((entry) => entry.save));
  const puts: RecordState[] = [];
  for (const [id, kind] of keys) {
    const record = visible(id, kind, canon.get(id), byRecord.get(id));
    if (record) puts.push(record);
    else {
      const previous = store.get(id);
      if (previous) puts.push({ ...previous, val: {}, canon: null, vdeleted: true, rev: 0, stamps: {} });
    }
  }
  return {
    remaining,
    byRecord,
    outcomes,
    keys,
    batch: {
      puts,
      pendingRemove: [...outcomes.keys()],
      outcomes: durableOutcomes,
      meta: { appliedPos: position, appliedSeq: sequence, devices, dirty: [...dirty], ...extraMeta },
    },
  };
};
