import { mergeText } from "../core/text";
import type { RecordState } from "../core/types";
import type { NativeEvidenceFiles } from "./evidence-files";
import { nativeGraphCovers } from "./graph";
import { type NativeOverlay, nativeFieldAddress } from "./metadata";
import type { NativeIntent, NativeLineage, NativeRequirement } from "./metadata-types";
import { captureNativeOriginRows, readNativeOriginProofs } from "./origin-proof";
import { nativeOriginBelongs } from "./origins";
import { resolveNativeOriginalDependencies } from "./raw-dependencies";
import { NativeProofUnavailable, NativeResources } from "./resources";

const refused = (row: NativeRequirement) =>
  row.status === "refused" || row.status === "dropped" || row.status === "unconfirmed";
const uncovered = (original: ReturnType<typeof resolveNativeOriginalDependencies>, accepted: string[]) =>
  original.originalRequirements.filter(({ graph }) => !accepted.some((state) => nativeGraphCovers(state, graph)));

const repairOriginalIntents = (
  overlay: NativeOverlay,
  intents: NativeIntent[],
  original: ReturnType<typeof resolveNativeOriginalDependencies>,
  accepted: string[],
) => {
  const missing = uncovered(original, accepted);
  for (const [index, intent] of intents.entries()) {
    const requirements = original.prefixRequirements[index]!;
    const retired = missing.some(({ row }) => requirements.includes(row.id) && refused(row));
    if (
      JSON.stringify(requirements) === JSON.stringify(intent.requirements) &&
      (!retired || intent.disposition === "retired")
    )
      continue;
    overlay.put({
      ...intent,
      requirements,
      disposition: retired ? "retired" : intent.disposition,
      revision: intent.revision + 1,
    });
  }
};

const acceptedGraphs = (overlay: NativeOverlay, lineage: NativeLineage, actual: string, resources: NativeResources) => {
  const accepted = [actual];
  for (const id of lineage.transitions) {
    const row = overlay.get("native-transition", nativeFieldAddress(lineage.binding), id);
    if (!row) throw new NativeProofUnavailable(new Error("Native transition proof is missing"));
    accepted.push(resources.existingGraph(row.oldAccepted));
  }
  return accepted;
};

/** Old foundation rows are repaired only from exact retained frames and their real causal support. */
export const settleNativeLineageDependencies = (
  overlay: NativeOverlay,
  files: NativeEvidenceFiles | undefined,
  lineage: NativeLineage,
  canonical: RecordState | undefined,
) => {
  const basis = overlay.get("native-basis", nativeFieldAddress(lineage.binding), lineage.basisId);
  if (!basis) return lineage.status;
  if (!files) throw new NativeProofUnavailable(new Error("Native evidence owner is missing"));
  const resources = new NativeResources(files, lineage.binding, lineage.localAuthorityId, new AbortController().signal);
  try {
    const origins = overlay
      .rows("native-requirement", lineage.binding.itemId)
      .flatMap((row) => overlay.rows("native-origin", row.producer))
      .filter((row) => nativeOriginBelongs(row, lineage.id));
    const intents = overlay
      .rows("native-intent", lineage.id)
      .filter((row) => row.sequence <= lineage.sequence)
      .sort((a, b) => a.sequence - b.sequence);
    const actual = canonical?.texts?.[lineage.binding.path] ?? mergeText([]).state;
    const accepted = acceptedGraphs(overlay, lineage, actual, resources);
    const basisGraph = resources.existingGraph(basis.graph);
    const source = overlay.get("native-source", lineage.binding.itemId, lineage.sourceId);
    if (!source) throw new NativeProofUnavailable(new Error("Original exposure source is unavailable"));
    const captured = captureNativeOriginRows(origins, {
      basis: (id) => overlay.get("native-basis", nativeFieldAddress(lineage.binding), id),
      requirement: (id) => overlay.get("native-requirement", lineage.binding.itemId, id),
    });
    const catalogue = readNativeOriginProofs(captured, { source, lineage, basis }, resources);
    const original = resolveNativeOriginalDependencies({
      basis: basisGraph,
      accepted,
      frames: intents.map((row) => resources.existingRaw(row.rawFrame)),
      writer: lineage.writer.clientID,
      basisRequirements: basis.requirements.map((id) => overlay.get("native-requirement", lineage.binding.itemId, id)),
      catalogue,
      resources,
    });
    repairOriginalIntents(overlay, intents, original, accepted);
    const missing = uncovered(original, accepted);
    if (missing.some(({ row }) => refused(row))) return "retired" as const;
    if (missing.some(({ row }) => row.status === "unknown")) return "unknown" as const;
    return nativeGraphCovers(actual, basisGraph) ? "active" : lineage.status;
  } finally {
    resources.release();
  }
};
