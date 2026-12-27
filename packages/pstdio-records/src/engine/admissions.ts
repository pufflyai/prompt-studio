import { readNative } from "../native/metadata";
import { readAdmission } from "../store/outcomes";
import type { Store } from "../store/store";
import type { CommitBatch, PendingEntry, SaveAdmission } from "../store/types";
import type { SaveOutcome } from "./state";

export class OperationAdmissionError extends Error {
  constructor(readonly code: "operation_id_reused" | "operation_already_admitted") {
    super(code);
  }
}

export const admissionOf = (store: Pick<Store, "outcome">, id: string) => readAdmission(store.outcome(id)?.detail);

type AdmissionStore = Pick<Store, "outcome" | "hasPending" | "staged">;
export type CachedOutcomes = ReadonlyMap<string, SaveOutcome>;

// Sequence numbers are only a starting point. Caller IDs can occupy any future
// number, and a folded alias can outlive its original pending row.
export const saveSequence = (
  store: AdmissionStore,
  device: string,
  initial: number,
  pending: PendingEntry[],
  cached?: CachedOutcomes,
) => {
  let saveN = initial;
  const aliases = new Set<string>();
  for (const { save } of pending) if (save.supersedes) for (const id of save.supersedes) aliases.add(id);
  const occupied = (id: string) =>
    aliases.has(id) || store.hasPending(id) || store.outcome(id) || readNative(store, "native-carrier", id, id);
  const next = () => {
    for (;;) {
      if (!Number.isSafeInteger(++saveN)) throw new Error("Save sequence exhausted");
      const id = `${device}:${saveN}`;
      if (!cached?.has(id) && !occupied(id)) return id;
    }
  };
  // Repeated no-ops share their in-memory synced receipt, never a durable ID.
  const noop = () => {
    const prefix = `${device}:noop`;
    for (let n = 0; ; n++) {
      const id = n ? `${prefix}:${n}` : prefix;
      const previous = cached?.get(id);
      if (previous && (previous.status !== "synced" || previous.dropped?.length)) continue;
      if (!occupied(id)) return id;
    }
  };
  return {
    next,
    noop,
    get saveN() {
      return saveN;
    },
  };
};

export const checkAdmission = (
  store: AdmissionStore,
  pending: PendingEntry[],
  id?: string,
  admission?: SaveAdmission,
) => {
  if (admission && (!id || !admission.fingerprint))
    throw new Error("Operation admission requires an ID and fingerprint");
  if (id !== undefined && !id) throw new Error("Operation ID must be nonempty");
  if (!id) return;
  // Structural native identity outlives its current SQL body and bounded public outcomes.
  if (readNative(store, "native-carrier", id, id)) throw new OperationAdmissionError("operation_id_reused");
  const previous = store.outcome(id);
  if (!previous && !store.hasPending(id) && !pending.some(({ save }) => save.supersedes?.includes(id))) return;
  if (admissionOf(store, id)?.fingerprint !== admission?.fingerprint)
    throw new OperationAdmissionError("operation_id_reused");
  throw new OperationAdmissionError("operation_already_admitted");
};

export const admissionEntry = (id: string, admission: SaveAdmission, outcome?: SaveOutcome) => ({
  save: id,
  status: outcome?.status ?? "authored",
  detail: { ...outcome, admission: structuredClone(admission) },
});

export const withAdmission = (
  batch: CommitBatch,
  entry: { id: string; admission: SaveAdmission } | undefined,
  outcome: SaveOutcome | undefined,
) => {
  if (!entry) return batch;
  const previous = batch.outcomes?.find((value) => value.save === entry.id);
  const receipt = admissionEntry(entry.id, entry.admission, outcome);
  return {
    ...batch,
    outcomes: [
      ...(batch.outcomes ?? []).filter((value) => value.save !== entry.id),
      { ...receipt, detail: { ...(previous?.detail as object), ...receipt.detail } },
    ],
  };
};
