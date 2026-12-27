import type { Change, Save } from "../core/types";
import { sealNativeAssignments } from "../native/assignment";
import type { NativeEvidenceFiles } from "../native/evidence-files";
import { NativeOverlay } from "../native/metadata";
import type { StoreReadView } from "../store/store";
import type { PendingEntry } from "../store/types";
import { admissionEntry, type CachedOutcomes, checkAdmission, withAdmission } from "./admissions";
import { planLocalAuthor } from "./local-author";
import { planBatches } from "./ordered";
import type { OrderedPolicy } from "./ordered-policy";
import type { SaveOptions } from "./replica";
import type { ChangeEvent, SaveOutcome } from "./state";

export interface AuthoredState {
  save: Save;
  pending: PendingEntry[];
  byRecord: Map<string, Save[]>;
  outcomes: Map<string, SaveOutcome>;
  event?: ChangeEvent;
  queued: boolean;
}
export const planAuthoredSave = (
  read: StoreReadView,
  device: string,
  authored: ReturnType<typeof planLocalAuthor>,
  options: SaveOptions,
  immediate: boolean,
  policy?: OrderedPolicy,
  evidence?: NativeEvidenceFiles,
  native = new NativeOverlay(read),
  replaced = false,
) => {
  const { save, meta } = authored;
  const admitted = options.admission ? { id: save.id, admission: options.admission } : undefined;
  if (immediate) {
    const counter = meta.counter + 1;
    sealNativeAssignments(native, [{ save, batch: null }], counter, meta);
    const ordered = planBatches(
      read,
      device,
      [{ seq: meta.appliedSeq + 1, device, counter, saves: [save] }],
      authored.next,
      { saveN: authored.saveN, counter },
      policy,
      { overlay: native, evidence },
    )!;
    const state: AuthoredState = {
      save,
      pending: ordered.remaining,
      byRecord: ordered.byRecord,
      outcomes: ordered.outcomes,
      queued: false,
      event: {
        ids: [...ordered.keys.keys()],
        kinds: [...ordered.kinds],
        origin: "local",
        seq: ordered.batch.meta.appliedSeq,
      },
    };
    const outcome = ordered.outcomes.get(save.id);
    return {
      batch: {
        ...withAdmission(ordered.batch, admitted, outcome),
        localSave: outcome?.status === "synced" ? save : undefined,
      },
      value: state,
    };
  }
  const state: AuthoredState = {
    save,
    pending: authored.next,
    byRecord: authored.index,
    outcomes: new Map(),
    queued: true,
    event: {
      ids: [...authored.kinds.keys()],
      kinds: [...new Set(authored.kinds.values())],
      origin: "local",
      seq: meta.appliedSeq,
    },
  };
  return {
    batch: {
      ...native.patch(),
      localSave: save,
      puts: authored.puts,
      ...(replaced ? { pendingReplace: authored.next } : { pendingAdd: [save] }),
      meta: { saveN: authored.saveN },
      ...(options.admission && { outcomes: [admissionEntry(save.id, options.admission)] }),
    },
    value: state,
  };
};

export const planReplicaSave = (
  read: StoreReadView,
  device: string,
  pending: PendingEntry[],
  input: Change[],
  options: SaveOptions,
  immediate: boolean,
  policy?: OrderedPolicy,
  evidence?: NativeEvidenceFiles,
  cached?: CachedOutcomes,
) => {
  checkAdmission(read, pending, options.id, options.admission);
  const authored = planLocalAuthor(read, device, pending, input, options, cached);
  if (authored.save.changes.length)
    return planAuthoredSave(read, device, authored, options, immediate, policy, evidence);
  const state: AuthoredState = {
    save: authored.save,
    pending,
    byRecord: new Map(),
    outcomes: new Map([[authored.save.id, { status: "synced" }]]),
    queued: false,
  };
  return {
    batch: options.admission
      ? { outcomes: [admissionEntry(authored.save.id, options.admission, { status: "synced" })] }
      : {},
    value: state,
  };
};
