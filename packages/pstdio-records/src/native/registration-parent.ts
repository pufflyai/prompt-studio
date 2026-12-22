import type { StoreReadView } from "../store/store";
import { nativeHash } from "./binding";
import { verifyNativeContext } from "./context";
import { nativeFieldAddress, nativeRows, readNative } from "./metadata";
import type { NativeRequirement } from "./metadata-types";
import type { NativeChildRegistration, NativeParentProof } from "./operation-types";
import { captureNativeOriginProofs, prepareNativeOriginProofs } from "./origin-proof";
import { nativeOrigins } from "./origins";
import { prepareNativeRawDependencies } from "./raw-dependencies";
import { NativeProofUnavailable, type NativeResources } from "./resources";
import { NativeSourceUnavailable, pendingFieldGraph } from "./snapshot";
import { nativeNormalization } from "./span-types";

const prepareParent = async (
  read: StoreReadView,
  device: string,
  input: NativeChildRegistration,
  proof: NativeParentProof,
  canonical: string,
  resources: NativeResources,
) => {
  const verified = verifyNativeContext(read, device, proof.context, input.signer);
  const binding = resources.binding;
  if (
    verified.source.id !== input.signer.ref.scopeId ||
    JSON.stringify(proof.context.family) !== JSON.stringify(input.family)
  )
    throw new NativeSourceUnavailable("Native child parent belongs to a different source or family");
  const id = nativeHash(JSON.stringify([proof.context.lineageId, proof.memberSequence]));
  const intent = readNative(read, "native-intent", proof.context.lineageId, id);
  if (!intent?.draft) return { kind: "unknown" as const, reason: "original-parent-proof-unavailable" };
  if (intent.disposition === "retired") return { kind: "retired" as const, reason: "original-parent-retired" };
  resources.existingBody(intent.original);
  resources.existingRaw(intent.rawFrame);
  if (!intent.body || !intent.carrierId) return { kind: "held" as const, reason: "original-parent-awaits-admission" };
  const carrier = readNative(read, "native-carrier", intent.carrierId, intent.carrierId);
  if (!carrier?.receipt || carrier.phase === "retained" || carrier.outcome?.status === "unconfirmed")
    return { kind: "unknown" as const, reason: "original-parent-awaits-reconciliation" };
  const body = resources.existingBody(intent.body);
  const received = input.signer.verify(carrier.receipt);
  if (
    carrier.body.saveHash !== intent.body.saveHash ||
    received.saveHash !== carrier.body.saveHash ||
    received.rawHash !== intent.rawHash ||
    received.memberSequence !== intent.sequence ||
    received.lineageId !== intent.lineageId ||
    received.fieldGraphHash !== carrier.graph.digest ||
    carrier.graph.normalization !== nativeNormalization
  )
    throw new NativeProofUnavailable(new Error("Original parent carrier proof differs"));
  await resources.existingGraphAsync(carrier.graph);
  const actual = pendingFieldGraph(body, binding);
  if (!actual || (await resources.views.normalizeAsync(actual)).digest !== carrier.graph.digest)
    throw new NativeProofUnavailable(new Error("Original parent body graph differs"));
  const requirementId = nativeHash(
    JSON.stringify(["parent", verified.source.id, intent.id, carrier.body, carrier.graph]),
  );
  const requirement: NativeRequirement = readNative(read, "native-requirement", binding.itemId, requirementId) ?? {
    format: 1,
    type: "native-requirement",
    id: requirementId,
    revision: 1,
    binding,
    localAuthorityId: resources.localAuthorityId,
    producer: body.id,
    aliases: body.supersedes ?? [],
    body: carrier.body,
    graph: carrier.graph,
    status: "pending",
  };
  const graph = await resources.existingGraphAsync(intent.draft);
  const basis = await resources.existingGraphAsync(verified.basis.graph);
  const accepted = [canonical];
  for (const id of verified.lineage.transitions) {
    const transition = readNative(read, "native-transition", nativeFieldAddress(binding), id);
    if (!transition) throw new NativeProofUnavailable(new Error("Original parent transition is missing"));
    accepted.push(await resources.existingGraphAsync(transition.oldAccepted));
  }
  const origins = nativeOrigins(read, binding.itemId, proof.context.lineageId);
  const frames = [...nativeRows(read, "native-intent", proof.context.lineageId)]
    .filter((row) => row.sequence <= proof.memberSequence)
    .sort((a, b) => a.sequence - b.sequence)
    .map((row) => resources.existingRaw(row.rawFrame));
  const captured = captureNativeOriginProofs(read, origins, binding.itemId, nativeFieldAddress(binding));
  const catalogue = await prepareNativeOriginProofs(captured, verified, resources, input.signer);
  const raw = await prepareNativeRawDependencies({
    basis,
    accepted,
    frames,
    writer: proof.context.writer.clientID,
    basisRequirements: verified.basis.requirements.map((id) =>
      readNative(read, "native-requirement", binding.itemId, id),
    ),
    origins,
    catalogue,
    completionRequirements: [],
    resources,
  });
  if (!(await resources.views.covers(raw.raw, graph)))
    throw new NativeProofUnavailable(new Error("Original parent draft is not backed by its exact frames"));
  return {
    kind: "prepared" as const,
    graph,
    requirements: [...new Set([requirement.id, ...raw.originalRequirements.map(({ row }) => row.id)])],
    requirement,
    fact: { context: proof.context, sequence: proof.memberSequence, intent, carrier },
  };
};

export const prepareNativeParents = async (
  read: StoreReadView,
  device: string,
  input: NativeChildRegistration,
  canonical: string,
  resources: NativeResources,
) => {
  const parents = [];
  for (const proof of input.parents) {
    const parent = await prepareParent(read, device, input, proof, canonical, resources);
    if (parent.kind !== "prepared") return parent;
    parents.push(parent);
  }
  return { kind: "prepared" as const, parents };
};
