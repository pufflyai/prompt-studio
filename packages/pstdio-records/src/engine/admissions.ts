import { readNative } from "../native/metadata";
import { readAdmission } from "../store/outcomes";
import type { Store } from "../store/store";
import type { CommitBatch, SaveAdmission } from "../store/types";
import type { SaveOutcome } from "./state";

export class OperationAdmissionError extends Error {
  constructor(readonly code: "operation_id_reused" | "operation_already_admitted") {
    super(code);
  }
}

export const admissionOf = (store: Pick<Store, "outcome">, id: string) => readAdmission(store.outcome(id)?.detail);

export const checkAdmission = (
  store: Pick<Store, "outcome" | "hasPending" | "staged">,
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
  if (!previous && !store.hasPending(id)) return;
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
