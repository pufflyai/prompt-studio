import type { Save } from "../core/types";
import type { StoreReadView } from "../store/store";
import { nativeHash } from "./binding";
import { nativeCoalescingCandidate } from "./coalescing";
import { completeNativeSave } from "./completion";
import { captureNativeConditions, nativeConditionReadHash } from "./condition-witness";
import { verifyNativeContext } from "./context";
import { NativeOverlay, nativeFieldAddress } from "./metadata";
import type { NativeCarrier, NativeIntent, NativeReceipt, NativeSigned } from "./metadata-types";
import { type NativeAuthorPreparation, nativeIntentId, type PreparedNativeAuthor } from "./preparation";
import { nativePreparationGuard, nativeRepresentationIdentity } from "./preparation-guard";
import { nativeSaveIdentity } from "./save-identity";
import { snapshotNativeField } from "./snapshot";

export type NativeAuthorResult =
  | { kind: "ready"; save: Save; receipt: NativeSigned<NativeReceipt> }
  | { kind: "held" | "unknown" | "retired"; reason: string; recovery: NativeIntent["rawFrame"] }
  | { kind: "needs-preparation" };

const conditionMatches = (read: StoreReadView, save: Save, condition: PreparedNativeAuthor["condition"]) =>
  !condition || nativeConditionReadHash(captureNativeConditions(read, save)) === condition.readHash;

const currentPreparation = (read: StoreReadView, device: string, prepared: NativeAuthorPreparation) => {
  prepared.resources.assertActive();
  const verified = verifyNativeContext(read, device, prepared.input.context, prepared.input.signer);
  const snapshot = snapshotNativeField(read, prepared.input.context.binding, prepared.original.changes);
  if (
    snapshot.token !== prepared.snapshot.token ||
    nativePreparationGuard(read, verified, nativeIntentId(prepared.input), snapshot.pending) !== prepared.guard
  )
    return undefined;
  return { verified, snapshot };
};

export const planUnknownNativeDraft = (
  read: StoreReadView,
  device: string,
  prepared: Exclude<NativeAuthorPreparation, { kind: "prepared" }>,
) => {
  const current = currentPreparation(read, device, prepared);
  if (!current) return { kind: "needs-preparation" as const };
  const { verified } = current;
  const overlay = new NativeOverlay(read);
  const unavailable = prepared.kind === "blocked" ? prepared.disposition : ("unknown" as const);
  const disposition = verified.lineage.status === "retired" ? "retired" : unavailable;
  const unavailableReason = prepared.kind === "blocked" ? prepared.reason : "proof-unavailable";
  const reason = verified.lineage.status === "retired" ? "lineage-retired" : unavailableReason;
  overlay.put({ ...verified.lineage, revision: verified.lineage.revision + 1, status: disposition });
  const intent: NativeIntent = {
    format: 1,
    type: "native-intent",
    id: nativeIntentId(prepared.input),
    revision: (prepared.previous?.revision ?? 0) + 1,
    binding: verified.source.binding,
    localAuthorityId: verified.source.localAuthorityId,
    lineageId: verified.lineage.id,
    sequence: prepared.input.memberSequence,
    rawHash: nativeHash(prepared.input.update),
    rawFrame: prepared.rawFrame,
    originalAt: prepared.original.at,
    original: prepared.originalBody,
    originalCondition: prepared.originalCondition,
    disposition,
    requirements: prepared.previous?.requirements ?? [],
  };
  overlay.put(intent);
  return {
    kind: disposition,
    overlay,
    result: { kind: disposition, reason, recovery: prepared.rawFrame } satisfies NativeAuthorResult,
  };
};

const guardedAuthor = (read: StoreReadView, device: string, prepared: PreparedNativeAuthor) => {
  const current = currentPreparation(read, device, prepared);
  if (!current) return undefined;
  const { snapshot } = current;
  const binding = prepared.input.context.binding;
  const initial = completeNativeSave(read, device, snapshot.pending, prepared.original, binding, prepared.raw);
  const candidate = prepared.represented ? nativeCoalescingCandidate(read, snapshot.pending, initial.save) : undefined;
  if (prepared.represented && (!candidate || nativeRepresentationIdentity(candidate) !== prepared.represented))
    return undefined;
  const authored = candidate
    ? completeNativeSave(read, device, snapshot.pending, prepared.original, binding, prepared.raw, candidate)
    : initial;
  const identity = nativeSaveIdentity(authored.save);
  if (identity.saveHash !== prepared.body.saveHash || identity.changesHash !== prepared.body.changesHash)
    return undefined;
  if (!conditionMatches(read, authored.save, prepared.condition)) return undefined;
  return { ...current, authored, candidate };
};

/** Final facts and actual completion bind the prepared verdict to this one synchronous mutation. */
export const planNativeAuthor = (read: StoreReadView, device: string, prepared: PreparedNativeAuthor) => {
  const current = guardedAuthor(read, device, prepared);
  if (!current) return { kind: "needs-preparation" as const };
  const { verified, snapshot, authored, candidate } = current;
  const { input } = prepared;
  const binding = input.context.binding;
  const overlay = new NativeOverlay(read);
  const classified = prepared.classified;
  for (const requirement of prepared.requirements)
    if (!overlay.get("native-requirement", binding.itemId, requirement.id)) overlay.put(requirement);
  const lineage = {
    ...verified.lineage,
    revision: verified.lineage.revision + 1,
    sequence: input.memberSequence,
    rawHash: nativeHash(input.update),
    rawFrame: prepared.rawFrame,
    draft: prepared.draft,
    completionRequirements: prepared.requirements.map((requirement) => requirement.id),
    status: classified.kind === "ready" ? ("active" as const) : classified.kind,
    latestCarrier: classified.kind === "ready" ? authored.save.id : verified.lineage.latestCarrier,
  };
  const intent: NativeIntent = {
    format: 1,
    type: "native-intent",
    id: nativeIntentId(input),
    binding,
    localAuthorityId: verified.source.localAuthorityId,
    revision: (prepared.previous?.revision ?? 0) + 1,
    lineageId: lineage.id,
    sequence: input.memberSequence,
    rawHash: nativeHash(input.update),
    rawFrame: prepared.rawFrame,
    originalAt: prepared.original.at,
    original: prepared.originalBody,
    originalCondition: prepared.originalCondition,
    draft: prepared.draft,
    disposition: classified.kind,
    requirements: prepared.requirements.map((requirement) => requirement.id),
    ...(classified.kind === "ready" && { body: prepared.body, carrierId: authored.save.id }),
  };
  overlay.put(lineage);
  overlay.put(intent);
  if (classified.kind !== "ready")
    return {
      kind: classified.kind,
      result: {
        kind: classified.kind,
        reason: classified.reason,
        recovery: prepared.rawFrame,
      } satisfies NativeAuthorResult,
      overlay,
    };
  const payload: NativeReceipt = {
    format: "records-t-v1",
    normalization: prepared.graph.normalization,
    lineageId: lineage.id,
    memberSequence: input.memberSequence,
    rawHash: intent.rawHash,
    saveId: authored.save.id,
    saveHash: prepared.body.saveHash,
    changesHash: prepared.body.changesHash,
    fieldGraphHash: prepared.graph.digest,
  };
  const receipt = input.signer.sign(payload);
  const carrier: NativeCarrier = {
    format: 1,
    type: "native-carrier",
    id: authored.save.id,
    binding,
    localAuthorityId: verified.source.localAuthorityId,
    revision: 1,
    body: prepared.body,
    graph: prepared.graph,
    condition: prepared.condition,
    components: [
      ...(candidate?.carrier.components ?? []),
      {
        lineageId: lineage.id,
        intentId: intent.id,
        sourceId: verified.source.id,
        basisId: verified.basis.id,
        rawFrame: prepared.rawFrame,
        draft: prepared.draft,
        requirements: [...new Set([...verified.basis.requirements, ...intent.requirements])],
      },
    ],
    phase: "ready",
    everAssigned: false,
    epoch: snapshot.epoch,
    receipt,
  };
  overlay.put(carrier);
  if (candidate) {
    const previous = candidate.carrier;
    overlay.put({ ...previous, phase: "continued", continuedBy: carrier.id, revision: previous.revision + 1 });
    for (const component of previous.components) {
      const previousLineage = overlay.get("native-lineage", nativeFieldAddress(binding), component.lineageId);
      if (previousLineage && previousLineage.id !== lineage.id)
        overlay.put({ ...previousLineage, latestCarrier: carrier.id, revision: previousLineage.revision + 1 });
    }
  }
  return {
    kind: "ready" as const,
    result: { kind: "ready", save: authored.save, receipt } satisfies NativeAuthorResult,
    overlay,
    authored,
    replaced: !!prepared.represented,
    address: nativeFieldAddress(binding),
  };
};
