import { type Adoption, planAdoption } from "../engine/adoption";
import type { Store } from "../store/store";
import type { PendingEntry } from "../store/types";
import type { NativeEvidenceFiles } from "./evidence-files";
import { NativeOverlay, nativeFieldAddress } from "./metadata";
import type { NativeCarrier } from "./metadata-types";
import { planRetainNativePending } from "./retention";
import { type PreparedNativeTransition, prepareNativeTransition } from "./transition-preparation";

const settleSummaryComponents = (overlay: NativeOverlay, carrier: NativeCarrier, deleted: boolean) => {
  for (const component of carrier.components) {
    const lineage = overlay.get("native-lineage", nativeFieldAddress(carrier.binding), component.lineageId);
    const intent = overlay.get("native-intent", component.lineageId, component.intentId);
    const retired = deleted || lineage?.status === "retired";
    if (lineage) overlay.put({ ...lineage, status: retired ? "retired" : "unknown", revision: lineage.revision + 1 });
    if (intent) overlay.put({ ...intent, disposition: retired ? "retired" : "unknown", revision: intent.revision + 1 });
  }
};

const settleSummary = (overlay: NativeOverlay, prepared: PreparedNativeTransition, remaining: PendingEntry[]) => {
  const live = new Set(remaining.map((entry) => entry.save.id));
  for (const { carrier } of prepared.captured.current) {
    if (live.has(carrier.id) || carrier.phase === "retained") continue;
    overlay.put({ ...carrier, phase: "settled", outcome: { status: "unconfirmed" }, revision: carrier.revision + 1 });
    const target = prepared.captured.targetById.get(carrier.binding.itemId);
    settleSummaryComponents(overlay, carrier, target?.deleted ?? false);
  }
};

/** Async file preparation, then one synchronous final read/adoption. Every admitted lease drains in finally. */
export const adoptNativeReplica = async (
  store: Store,
  device: string,
  files: NativeEvidenceFiles | undefined,
  input: Adoption,
  signal: AbortSignal,
  install: (plan: ReturnType<typeof planAdoption>, previous: PendingEntry[]) => void,
) => {
  const owned = {
    ...input,
    records: [...input.records],
    buckets: [...input.buckets],
    pages: { ...input.pages },
    devices: { ...input.devices },
  };
  for (;;) {
    signal.throwIfAborted();
    const prepared = await prepareNativeTransition(store, files, owned, signal);
    try {
      const applied = store.plan("commit", (read) => {
        if (prepared && !prepared.current(read)) return { batch: {}, value: undefined };
        const previous = read.pending();
        const overlay = new NativeOverlay(read);
        prepared?.install(overlay);
        const refound = owned.refound && owned.epoch !== read.meta().epoch;
        const retained = refound
          ? planRetainNativePending(
              read,
              {
                reason: "refound",
                epoch: owned.epoch,
                manifest: owned.manifest,
                headSequence: owned.upToSeq,
              },
              overlay,
            )
          : undefined;
        const plan = planAdoption(read, device, owned, retained?.remaining ?? previous);
        if (prepared && !refound) settleSummary(overlay, prepared, plan.remaining);
        const stages = overlay.patch();
        const batch = {
          ...plan.batch,
          stagedAdd: stages.stagedAdd,
          stagedRemove: stages.stagedRemove,
          outcomes: [...plan.batch.outcomes, ...(retained?.batch.outcomes ?? [])],
        };
        return { batch, value: { plan: { ...plan, batch }, previous } };
      });
      if (!applied) continue;
      // Install queue state before any durability/cancellation await can leave the SQL state ahead of Replica.
      install(applied.plan, applied.previous);
      await store.durable();
      prepared?.assertActive();
      signal.throwIfAborted();
      return;
    } finally {
      prepared?.release();
    }
  }
};
