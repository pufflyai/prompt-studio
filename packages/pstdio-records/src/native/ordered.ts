import { mergeText } from "../core/text";
import type { RecordState, Save } from "../core/types";
import type { SaveOutcome } from "../engine/state";
import type { NativeEvidenceFiles } from "./evidence-files";
import { NativeGraphError, nativeGraphCovers } from "./graph";
import { type NativeOverlay, nativeFieldAddress } from "./metadata";
import type { NativeCarrier, NativeLineage, NativeRequirement } from "./metadata-types";
import { NativeProofUnavailable, readNativeGraph } from "./resources";
import { nativeSaveIdentity } from "./save-identity";
import { observeNativeTerminal } from "./terminal";

export interface NativeOrderedEffect {
  save: Save;
  effective: Save;
  outcome: SaveOutcome;
  position: number;
  epoch: number;
  canonical(id: string): RecordState | undefined;
}
const proofUnavailable = (error: unknown) =>
  error instanceof NativeProofUnavailable || error instanceof NativeGraphError;

const producerStatus = (row: NativeRequirement, effect: NativeOrderedEffect) => {
  if (![effect.save.id, ...(effect.save.supersedes ?? [])].includes(row.producer)) return row.status;
  if (row.producer === effect.save.id && nativeSaveIdentity(effect.effective).saveHash !== row.body.saveHash)
    return "unknown";
  if (effect.outcome.status === "refused") return "refused";
  if (effect.outcome.dropped?.some((path) => path.id === row.binding.itemId)) return "dropped";
  return "unconfirmed";
};

const settleRequirement = (
  row: NativeRequirement,
  overlay: NativeOverlay,
  files: NativeEvidenceFiles | undefined,
  effect: NativeOrderedEffect,
) => {
  // Authoritative Core reads remain outside the auxiliary proof classification.
  const canonical = effect.canonical(row.binding.itemId);
  let status = row.status;
  if (canonical?.deleted || (canonical && canonical.kind !== row.binding.kind)) status = "dropped";
  else {
    try {
      const required = readNativeGraph(files, row.binding, row.localAuthorityId, row.graph);
      const actual = canonical?.texts?.[row.binding.path] ?? mergeText([]).state;
      if (nativeGraphCovers(actual, required)) status = "covered";
      else status = producerStatus(row, effect);
    } catch (error) {
      if (!proofUnavailable(error)) throw error;
      status = "unknown";
    }
  }
  if (status !== row.status)
    overlay.put({
      ...row,
      revision: row.revision + 1,
      status,
      observed: {
        device: effect.save.device,
        saveId: effect.save.id,
        position: effect.position,
        outcome: effect.outcome,
      },
    });
};

const settleLineage = (
  lineage: NativeLineage,
  overlay: NativeOverlay,
  files: NativeEvidenceFiles | undefined,
  effect: NativeOrderedEffect,
) => {
  if (lineage.status === "retired") return;
  const canonical = effect.canonical(lineage.binding.itemId);
  let status: NativeLineage["status"] = lineage.status;
  if (canonical?.deleted || (canonical && canonical.kind !== lineage.binding.kind)) status = "retired";
  else {
    const basis = overlay.get("native-basis", nativeFieldAddress(lineage.binding), lineage.basisId);
    if (!basis) return;
    const requirements = basis.requirements.map((id) => overlay.get("native-requirement", lineage.binding.itemId, id));
    try {
      const graph = readNativeGraph(files, lineage.binding, lineage.localAuthorityId, basis.graph);
      const actual = canonical?.texts?.[lineage.binding.path] ?? mergeText([]).state;
      if (nativeGraphCovers(actual, graph)) status = "active";
      else if (requirements.some((row) => row?.status === "unknown" || !row)) status = "unknown";
      else if (
        requirements.some(
          (row) => row?.status === "refused" || row?.status === "dropped" || row?.status === "unconfirmed",
        )
      )
        status = "retired";
    } catch (error) {
      if (!proofUnavailable(error)) throw error;
      status = "unknown";
    }
  }
  if (status !== lineage.status) overlay.put({ ...lineage, status, revision: lineage.revision + 1 });
};

const settleCarrierComponent = (
  carrier: NativeCarrier,
  component: NativeCarrier["components"][number],
  exact: boolean,
  overlay: NativeOverlay,
  files: NativeEvidenceFiles | undefined,
  effect: NativeOrderedEffect,
) => {
  const lineage = overlay.get("native-lineage", nativeFieldAddress(carrier.binding), component.lineageId);
  const intent = overlay.get("native-intent", component.lineageId, component.intentId);
  if (!lineage) return;
  const canonical = effect.canonical(carrier.binding.itemId);
  let status = lineage.status;
  if (status !== "retired") {
    try {
      const graph = readNativeGraph(files, carrier.binding, carrier.localAuthorityId, component.draft);
      const covered =
        canonical?.kind === carrier.binding.kind &&
        !canonical.deleted &&
        nativeGraphCovers(canonical.texts?.[carrier.binding.path] ?? mergeText([]).state, graph);
      if (!exact) status = "unknown";
      else status = covered ? "active" : "retired";
    } catch (error) {
      if (!proofUnavailable(error)) throw error;
      status = "unknown";
    }
  }
  if (status !== lineage.status) overlay.put({ ...lineage, status, revision: lineage.revision + 1 });
  if (intent && (effect.outcome.status === "refused" || status === "unknown" || status === "retired"))
    overlay.put({
      ...intent,
      disposition: status === "unknown" ? "unknown" : "retired",
      revision: intent.revision + 1,
    });
};

const settleCarrier = (
  carrier: NativeCarrier,
  overlay: NativeOverlay,
  files: NativeEvidenceFiles | undefined,
  effect: NativeOrderedEffect,
) => {
  const current = overlay.get("native-carrier", effect.save.id, effect.save.id);
  const represented =
    carrier.id !== effect.save.id &&
    current &&
    carrier.components.every((part) => current.components.some((next) => next.intentId === part.intentId));
  const exact = represented || nativeSaveIdentity(effect.effective).saveHash === carrier.body.saveHash;
  overlay.put({
    ...carrier,
    phase: "settled",
    revision: carrier.revision + 1,
    outcome: exact ? effect.outcome : { status: "unconfirmed" },
  });
  for (const component of carrier.components)
    settleCarrierComponent(carrier, component, !!exact, overlay, files, effect);
};

/** Called for every device before public outcome filtering/truncation. No protected signer is acquired. */
export const observeNativeOrdered = (
  overlay: NativeOverlay,
  files: NativeEvidenceFiles | undefined,
  effect: NativeOrderedEffect,
) => {
  const items = new Set([...effect.save.changes, ...effect.effective.changes].map((change) => change.id));
  for (const id of items) {
    for (const source of overlay.rows("native-source", id))
      observeNativeTerminal(overlay, source.binding, effect.canonical(id), effect.epoch);
    for (const requirement of overlay.rows("native-requirement", id))
      settleRequirement(requirement, overlay, files, effect);
    const addresses = new Set(overlay.rows("native-source", id).map((source) => nativeFieldAddress(source.binding)));
    for (const address of addresses)
      for (const lineage of overlay.rows("native-lineage", address)) settleLineage(lineage, overlay, files, effect);
  }
  for (const id of [effect.save.id, ...(effect.save.supersedes ?? [])]) {
    const carrier = overlay.get("native-carrier", id, id);
    if (carrier) settleCarrier(carrier, overlay, files, effect);
  }
};
