import type { Save } from "../core/types";
import type { StoreReadView } from "../store/store";
import { nativeBindingKey } from "./binding";
import { nativeCoalescingCandidate } from "./coalescing";
import { nativeFieldAddress, readNative } from "./metadata";
import type { NativeCarrierComponent, NativeReceipt, NativeSigned } from "./metadata-types";
import type { NativeResources } from "./resources";
import { NativeProofUnavailable } from "./resources";
import { pendingFieldGraph, type snapshotNativeField } from "./snapshot";
import { nativeNormalization } from "./span-types";

interface ComponentProof {
  read: StoreReadView;
  resources: NativeResources;
  sourceId: string;
  graph: string;
  accepted(graph: string): Promise<boolean>;
  requirementCovered(id: string): Promise<boolean>;
}
const componentCovered = async (component: NativeCarrierComponent, proof: ComponentProof) => {
  const { read, resources, sourceId, graph, accepted, requirementCovered } = proof;
  if (component.sourceId !== sourceId) return false;
  const address = nativeFieldAddress(resources.binding);
  const lineage = readNative(read, "native-lineage", address, component.lineageId);
  const basis = readNative(read, "native-basis", address, component.basisId);
  if (!lineage || !basis) throw new NativeProofUnavailable(new Error("Represented native basis is missing"));
  if (lineage.status === "retired") return false;
  for (const id of component.requirements) if (!(await requirementCovered(id))) return false;
  const draft = await resources.existingGraphAsync(component.draft);
  const basisGraph = await resources.existingGraphAsync(basis.graph);
  const ownBasis = async () => {
    if (!basis.requirements.length) return false;
    for (const id of basis.requirements) if (!(await requirementCovered(id))) return false;
    return resources.views.covers(graph, basisGraph);
  };
  return (await resources.views.covers(graph, draft)) && ((await accepted(basisGraph)) || (await ownBasis()));
};

/** Only actual same-authority ready components can supply an unaccepted represented footprint. */
export const prepareNativeRepresentation = async (
  read: StoreReadView,
  snapshot: ReturnType<typeof snapshotNativeField>,
  incoming: Save,
  resources: NativeResources,
  sourceId: string,
  transitions: string[],
  verifyReceipt: (receipt: NativeSigned<NativeReceipt>) => NativeReceipt,
) => {
  const candidate = nativeCoalescingCandidate(read, snapshot.pending, incoming);
  if (!candidate) return undefined;
  const { carrier } = candidate;
  if (
    carrier.epoch !== snapshot.epoch ||
    carrier.localAuthorityId !== resources.localAuthorityId ||
    nativeBindingKey(carrier.binding) !== nativeBindingKey(resources.binding) ||
    !carrier.receipt
  )
    return undefined;
  const receipt = verifyReceipt(carrier.receipt);
  if (
    receipt.normalization !== nativeNormalization ||
    carrier.graph.normalization !== nativeNormalization ||
    receipt.saveHash !== carrier.body.saveHash ||
    receipt.fieldGraphHash !== carrier.graph.digest
  )
    throw new NativeProofUnavailable(new Error("Represented carrier certificate differs"));
  const graph = await resources.existingGraphAsync(carrier.graph);
  const actual = pendingFieldGraph(candidate.previous.save, resources.binding);
  if (!actual || (await resources.views.normalizeAsync(actual)).digest !== carrier.graph.digest)
    throw new Error("Native pending graph differs from its stored certificate");
  const producerIds = new Set([carrier.id, ...(candidate.previous.save.supersedes ?? [])]);
  const componentIds = new Set(carrier.components.map((component) => component.intentId));
  const accepted = async (required: string) => {
    if (await resources.views.covers(snapshot.canonical, required)) return true;
    for (const old of transitions) if (await resources.views.covers(old, required)) return true;
    return false;
  };
  const requirementCovered = async (id: string) => {
    const row = readNative(read, "native-requirement", resources.binding.itemId, id);
    if (!row) throw new NativeProofUnavailable(new Error("Represented native requirement is missing"));
    const required = await resources.existingGraphAsync(row.graph);
    if (await accepted(required)) return true;
    const producer = readNative(read, "native-carrier", row.producer, row.producer);
    return (
      producerIds.has(row.producer) &&
      producer?.body.saveHash === row.body.saveHash &&
      producer.components.every((part) => componentIds.has(part.intentId)) &&
      (await resources.views.covers(graph, required))
    );
  };
  const proof = { read, resources, sourceId, graph, accepted, requirementCovered };
  for (const component of carrier.components) if (!(await componentCovered(component, proof))) return undefined;
  return { candidate, graph, producerIds };
};

export type NativeRepresentation = Awaited<ReturnType<typeof prepareNativeRepresentation>>;
