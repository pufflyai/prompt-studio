import { bucketOf } from "../core/ids";
import { checkLimits, StorageLimitError, validateChanges } from "../core/limits";
import { applyCanonical, conflicts } from "../core/merge";
import { type Change, type OrderedBatch, POS_SLOTS, pos, type RecordState, type Save } from "../core/types";
import type { NativeEvidenceFiles } from "../native/evidence-files";
import { NativeOverlay } from "../native/metadata";
import { observeNativeOrdered } from "../native/ordered";
import { readAdmission } from "../store/outcomes";
import type { StoreReadView } from "../store/store";
import { BUCKETS, type Meta, type PendingEntry } from "../store/types";
import { authoredDraft, partialDraft } from "./history";
import { type OrderedPolicy, refuseOnConflict } from "./ordered-policy";
import { canonicalOf, pendingIndex, type SaveOutcome, visible } from "./state";

/** Invalid ordered input, distinct from failures reading or committing the store. */
export class InvalidRecordUpdateError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : "Invalid record update", { cause });
  }
}

const validateUpdate = <T>(work: () => T) => {
  try {
    return work();
  } catch (error) {
    throw new InvalidRecordUpdateError(error);
  }
};

const kindConflicts = (save: Save, canon: Map<string, RecordState | undefined>) => {
  const kinds = new Map<string, string>();
  const hits: { id: string; path: string }[] = [];
  for (const change of save.changes) {
    const previous = kinds.get(change.id) ?? canon.get(change.id)?.kind;
    if (previous && previous !== change.kind) hits.push({ id: change.id, path: "#kind" });
    kinds.set(change.id, previous ?? change.kind);
  }
  return hits;
};

const refusalFor = (save: Save, canon: Map<string, RecordState | undefined>) => {
  if (save.legacyCreate) {
    const [change] = save.changes;
    if (save.changes.length !== 1 || change.del || change.unset || save.supersedes)
      throw new Error("Invalid local-only creation");
    if (canon.get(change.id))
      return { status: "refused" as const, code: "already_exists", conflicts: [{ id: change.id, path: "#exists" }] };
  }
  const kinds = kindConflicts(save, canon);
  if (kinds.length) {
    const refused: SaveOutcome = { status: "refused", code: "kind_conflict", conflicts: kinds };
    return refused;
  }
  if (refuseOnConflict(save)) {
    const hits = save.changes.flatMap((change) =>
      conflicts(canon.get(change.id), change, save).map((path) => ({ id: change.id, path })),
    );
    if (hits.length) {
      const refused: SaveOutcome = { status: "refused", conflicts: hits };
      return refused;
    }
  }
};

const applySave = (save: Save, position: number, canon: Map<string, RecordState | undefined>, dirty: Set<number>) => {
  const refusal = refusalFor(save, canon);
  if (refusal) return refusal;
  const outcome: SaveOutcome = { status: "synced" };
  const next = new Map<string, RecordState | undefined>();
  const changed: string[] = [];
  for (const change of save.changes) {
    const before = next.has(change.id) ? next.get(change.id) : canon.get(change.id);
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
  policy?: OrderedPolicy;
  store: StoreReadView;
  native: NativeOverlay;
  evidence?: NativeEvidenceFiles;
  device: string;
  canon: Map<string, RecordState | undefined>;
  keys: Map<string, string>;
  kinds: Set<string>;
  dirty: Set<number>;
  outcomes: Map<string, SaveOutcome>;
  recoverLocal: Save[];
  durableOutcomes: Map<string, { save: string; status: string; detail: unknown }>;
}

const loadRecords = (context: OrderedContext, changes: Change[]) => {
  for (const change of changes) {
    context.keys.set(change.id, change.kind);
    context.kinds.add(change.kind);
    if (!context.canon.has(change.id)) {
      const previous = context.store.get(change.id);
      if (previous) context.kinds.add(previous.kind);
      context.canon.set(change.id, canonicalOf(previous));
    }
  }
};

// Only a single policy-owned row may be recomputed. Mixed conflicts, explicit
// conditions and structural refusals must stop the original atomic group.
const canReconcile = (context: OrderedContext, save: Save, refusal: SaveOutcome) => {
  const { conflicts, code } = refusal;
  if (save.conditional || code || !conflicts?.length || !context.policy?.canReconcileDerivedRow) return false;
  const row = context.canon.get(conflicts[0]!.id);
  if (!row || row.deleted || conflicts.some(({ id }) => id !== row.id)) return false;
  return context.policy.canReconcileDerivedRow({ row: structuredClone(row), save });
};

const applyOrderedSave = (context: OrderedContext, save: Save, position: number) => {
  validateUpdate(() => validateChanges(save.changes, context.store.schema, false));
  loadRecords(context, save.changes);
  // Store reads and local policy failures remain outside invalid-wire classification.
  const originalRefusal = context.policy && validateUpdate(() => refusalFor(save, context.canon));
  const planned =
    originalRefusal && !canReconcile(context, save, originalRefusal)
      ? { refused: originalRefusal }
      : context.policy?.({
          save,
          get(id) {
            if (!context.canon.has(id)) context.canon.set(id, canonicalOf(context.store.get(id)));
            const row = context.canon.get(id);
            return row ? structuredClone(row) : undefined;
          },
        });
  let outcome: SaveOutcome;
  let effective = save;
  if (planned && "refused" in planned) outcome = planned.refused;
  else {
    effective = planned ? { ...save, changes: planned.changes } : save;
    if (effective.changes !== save.changes) {
      validateUpdate(() => validateChanges(effective.changes, context.store.schema, false));
      loadRecords(context, effective.changes);
    }
    outcome = validateUpdate(() => applySave(effective, position, context.canon, context.dirty));
  }
  return { outcome, effective };
};

const recordLocalResult = (context: OrderedContext, save: Save, outcome: SaveOutcome) => {
  const ids = [save.id, ...(save.supersedes ?? [])];
  // Synthetic local-only contributions use item recovery. A guarded authored
  // creation still owns its operation receipt and the user's original draft.
  const original = save.legacyCreate && authoredDraft(context.store.outcome(save.id));
  if (save.legacyCreate && !original) {
    context.outcomes.set(save.id, outcome);
    if (outcome.status !== "synced") context.recoverLocal.push(save);
    return;
  }
  for (const id of ids) {
    const stored = context.store.outcome(id);
    const partial = partialDraft(stored);
    const result = partial ? { ...outcome, dropped: [...partial.dropped, ...(outcome.dropped ?? [])] } : outcome;
    context.outcomes.set(id, result);
    const clean = result.status === "synced" && !result.dropped?.length;
    const draft = original ?? partial?.save ?? { ...save, supersedes: undefined };
    if (clean && !original && !readAdmission(stored?.detail)) continue;
    context.durableOutcomes.delete(id);
    context.durableOutcomes.set(id, {
      save: id,
      status: outcome.status,
      detail: {
        ...result,
        ...(!clean && !context.native.get("native-carrier", id, id) && { save: draft }),
      },
    });
    if (context.durableOutcomes.size > 10000)
      context.durableOutcomes.delete(context.durableOutcomes.keys().next().value!);
  }
};

const applyBatch = (context: OrderedContext, batch: OrderedBatch) => {
  for (const [index, save] of batch.saves.entries()) {
    const position = pos(batch.seq, index);
    const { outcome, effective } = applyOrderedSave(context, save, position);
    observeNativeOrdered(context.native, context.evidence, {
      save,
      effective,
      outcome,
      position,
      epoch: context.store.meta().epoch,
      canonical(id) {
        if (!context.canon.has(id)) context.canon.set(id, canonicalOf(context.store.get(id)));
        return context.canon.get(id);
      },
    });
    if (save.device !== context.device) continue;
    recordLocalResult(context, save, outcome);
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
  store: StoreReadView,
  device: string,
  input: OrderedBatch[],
  pending: PendingEntry[],
  extraMeta: Partial<Meta>,
  policy?: OrderedPolicy,
  nativeInput?: { overlay?: NativeOverlay; evidence?: NativeEvidenceFiles },
) => {
  const meta = store.meta();
  const batches = input.filter((batch) => batch.seq > meta.appliedSeq);
  if (!batches.length) return undefined;
  const canon = new Map<string, RecordState | undefined>();
  const keys = new Map<string, string>();
  const kinds = new Set<string>();
  const devices = { ...meta.devices };
  const dirty = new Set(meta.dirty);
  const outcomes = new Map<string, SaveOutcome>();
  const recoverLocal: Save[] = [];
  const durableOutcomes: OrderedContext["durableOutcomes"] = new Map();
  const native = nativeInput?.overlay ?? new NativeOverlay(store);
  let sequence = meta.appliedSeq;
  let position = meta.appliedPos;
  for (const batch of batches) {
    validateUpdate(() => validateBatch(batch, sequence));
    sequence = batch.seq;
    position = pos(batch.seq, Math.max(0, batch.saves.length - 1));
    // A compacted relay may accept the same counter again under a fresh sequence.
    if (batch.counter <= (devices[batch.device] ?? 0)) continue;
    devices[batch.device] = batch.counter;
    applyBatch(
      {
        store,
        device,
        canon,
        keys,
        kinds,
        dirty,
        outcomes,
        recoverLocal,
        durableOutcomes,
        policy,
        native,
        evidence: nativeInput?.evidence,
      },
      batch,
    );
  }
  const remaining = pending.filter((entry) => !outcomes.has(entry.save.id));
  const byRecord = pendingIndex(remaining.map((entry) => entry.save));
  const puts: RecordState[] = [];
  for (const [id, requestedKind] of keys) {
    const previous = store.get(id);
    const kind = canon.get(id)?.kind ?? previous?.kind ?? requestedKind;
    kinds.add(kind);
    const record = visible(id, kind, canon.get(id), byRecord.get(id));
    if (record) puts.push(record);
    else {
      if (previous) puts.push({ ...previous, val: {}, canon: null, vdeleted: true, rev: 0, stamps: {} });
    }
  }
  return {
    remaining,
    byRecord,
    outcomes,
    keys,
    kinds,
    batch: {
      ...native.patch(),
      puts,
      recoverLocal,
      pendingRemove: [...outcomes.keys()],
      outcomes: [...durableOutcomes.values()],
      meta: { appliedPos: position, appliedSeq: sequence, devices, dirty: [...dirty], ...extraMeta },
    },
  };
};
