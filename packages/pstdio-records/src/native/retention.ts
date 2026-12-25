import type { StoreReadView } from "../store/store";
import type { CommitBatch, Meta, PendingEntry } from "../store/types";
import { nativeHash } from "./binding";
import { NativeOverlay, nativeFieldAddress } from "./metadata";
import type { NativeCarrier } from "./metadata-types";
import type { NativeResources } from "./resources";
import { nativeSaveIdentity } from "./save-identity";

export interface NativeStreamTarget {
  reason: "join" | "refound";
  epoch: number;
  manifest: string | null;
  headSequence: number;
}

const genuineTransition = (meta: Meta, target: NativeStreamTarget) =>
  target.reason === "refound"
    ? target.epoch !== meta.epoch
    : !meta.joined && meta.appliedPos > 0 && (target.epoch > 0 || target.headSequence > 0 || target.manifest !== null);

const retainComponents = (carrier: NativeCarrier, overlay: NativeOverlay) => {
  for (const component of carrier.components) {
    const lineage = overlay.get("native-lineage", nativeFieldAddress(carrier.binding), component.lineageId);
    const intent = overlay.get("native-intent", component.lineageId, component.intentId);
    if (lineage && lineage.status !== "retired")
      overlay.put({ ...lineage, status: "unknown", revision: lineage.revision + 1 });
    if (intent && intent.disposition !== "retired")
      overlay.put({ ...intent, disposition: "unknown", revision: intent.revision + 1 });
  }
};

/** Called only inside the actual stream-replacement plan; it never runs for an evidence outage. */
export const planRetainNativePending = (
  read: StoreReadView,
  target: NativeStreamTarget,
  overlay = new NativeOverlay(read),
) => {
  const meta = read.meta();
  if (!genuineTransition(meta, target))
    throw new Error("Native pending retention requires a genuine stream transition");
  const transitionId = nativeHash(JSON.stringify([meta.epoch, meta.manifest, meta.appliedSeq, target]));
  const remaining: PendingEntry[] = [];
  const retained: string[] = [];
  const outcomes: NonNullable<CommitBatch["outcomes"]> = [];
  for (const entry of read.pending()) {
    const carrier = overlay.get("native-carrier", entry.save.id, entry.save.id);
    if (!carrier) {
      remaining.push(entry);
      continue;
    }
    if (
      carrier.phase === "settled" ||
      nativeSaveIdentity(entry.save).saveHash !== carrier.body.saveHash ||
      (carrier.everAssigned && carrier.seal?.counter !== entry.batch)
    )
      throw new Error("Native transition cannot change an original pending body/assignment");
    overlay.put({
      ...carrier,
      phase: "retained",
      revision: carrier.revision + 1,
      retention: {
        transitionId,
        reason: target.reason,
        previousEpoch: meta.epoch,
        targetEpoch: target.epoch,
        targetManifest: target.manifest,
        bodyBacked: false,
      },
    });
    retainComponents(carrier, overlay);
    for (const id of [entry.save.id, ...(entry.save.supersedes ?? [])])
      outcomes.push({ save: id, status: "unconfirmed", detail: { status: "unconfirmed" } });
    retained.push(entry.save.id);
  }
  return { batch: { ...overlay.patch(), outcomes }, remaining, retained, transitionId };
};

/** A file-backed body is not terminal: carrier/intent identity reservations remain after this row leaves SQL. */
export const planReleaseNativePendingBody = (read: StoreReadView, id: string, resources: NativeResources) => {
  resources.assertActive();
  const overlay = new NativeOverlay(read);
  const carrier = overlay.get("native-carrier", id, id);
  const entry = read.nativeRetainedPending(id);
  if (!carrier || carrier.phase !== "retained" || !carrier.retention || !entry) return undefined;
  const body = resources.existingBody(carrier.body);
  if (nativeSaveIdentity(body).saveHash !== nativeSaveIdentity(entry.save).saveHash)
    throw new Error("Native retained body backing identifies a different request");
  resources.assertActive();
  overlay.put({
    ...carrier,
    revision: carrier.revision + 1,
    retention: { ...carrier.retention, bodyBacked: true },
  });
  return { ...overlay.patch(), pendingRemove: [id] } satisfies CommitBatch;
};
