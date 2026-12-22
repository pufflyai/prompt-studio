import type { StoreReadView } from "../store/store";
import { nativeBindingKey, nativeHash } from "./binding";
import { nativeBasisPayload, verifyNativeContext } from "./context";
import { mergeNativeGraphs } from "./graph";
import { nativeFieldAddress, nativeRows, readNative } from "./metadata";
import type { NativeBasis, NativeContext, NativeSource } from "./metadata-types";
import { assertNativeSigner, nativeWriterId } from "./open";
import type { NativeChildRegistration } from "./operation-types";
import { prepareNativeParents } from "./registration-parent";
import { NativeProofUnavailable, type NativeResources } from "./resources";
import { NativeSourceUnavailable, snapshotNativeField } from "./snapshot";

/** A valid signature alone does not pair a view with one of this source's families. */
export const captureNativeChildViewOwner = (
  read: StoreReadView,
  device: string,
  input: NativeChildRegistration,
  source: NativeSource,
  basis: NativeBasis,
) => {
  const address = nativeFieldAddress(source.binding);
  const exposureOwner = basis.id.startsWith("exposure:") ? basis.id.split(":")[1] : undefined;
  const owner = exposureOwner
    ? readNative(read, "native-lineage", address, exposureOwner)
    : [...nativeRows(read, "native-lineage", address)].find((row) => row.basisId === basis.id);
  if (!owner) return undefined;
  if (
    owner.sourceId !== source.id ||
    owner.localAuthorityId !== source.localAuthorityId ||
    nativeBindingKey(owner.binding) !== nativeBindingKey(source.binding) ||
    owner.familyHash !== nativeHash(JSON.stringify(input.family))
  )
    throw new NativeSourceUnavailable("Native child view belongs to a different source or family");
  if (
    exposureOwner &&
    basis.id !==
      `exposure:${owner.id}:${nativeHash(JSON.stringify([basis.graph, basis.canonical, basis.requirements]))}`
  )
    throw new NativeSourceUnavailable("Native child exposure differs from its owning lineage");
  const original = readNative(read, "native-basis", address, owner.basisId);
  if (!original) return undefined;
  const context: NativeContext = {
    format: "records-t-v1",
    binding: source.binding,
    localAuthorityId: source.localAuthorityId,
    lineageId: owner.id,
    basis: { body: JSON.stringify(nativeBasisPayload(original, source.generation)), mac: original.mac },
    family: input.family,
    writer: owner.writer,
  };
  const verified = verifyNativeContext(read, device, context, input.signer);
  return { owner, original, source: verified.source };
};

export const captureNativeChild = (read: StoreReadView, device: string, input: NativeChildRegistration) => {
  const { signer } = input;
  const supplied = signer.verify(input.basis);
  const family = signer.verify(input.family);
  const binding = supplied.binding;
  assertNativeSigner(binding, device, signer);
  if (
    !input.lineageId ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.writer.draftUUID) ||
    nativeWriterId(input.family, input.writer.draftUUID) !== input.writer.clientID
  )
    throw new NativeSourceUnavailable("Native child writer declaration differs");
  const address = nativeFieldAddress(binding);
  const lineageId = nativeHash(JSON.stringify([supplied.sourceId, input.lineageId]));
  const source = readNative(read, "native-source", binding.itemId, supplied.sourceId);
  const basis = readNative(read, "native-basis", address, supplied.basisId);
  if (!source || !basis) return undefined;
  if (
    !source.active ||
    JSON.stringify(source.issuer) !== JSON.stringify(signer.ref) ||
    JSON.stringify(nativeBasisPayload(basis, source.generation)) !== JSON.stringify(supplied) ||
    basis.mac !== input.basis.mac ||
    family.sourceId !== source.id ||
    family.sourceGeneration !== source.generation ||
    family.issuerId !== source.issuer.issuerId ||
    JSON.stringify(family.foundation) !== JSON.stringify(basis.canonical)
  )
    throw new NativeSourceUnavailable("Native child original view or family differs");
  const viewOwner = captureNativeChildViewOwner(read, device, input, source, basis);
  if (!viewOwner) return undefined;
  return { source, basis, binding, address, lineageId, viewOwner, snapshot: snapshotNativeField(read, binding) };
};

export const prepareNativeChild = async (
  read: StoreReadView,
  device: string,
  input: NativeChildRegistration,
  captured: NonNullable<ReturnType<typeof captureNativeChild>>,
  resources: NativeResources,
) => {
  const { basis, binding, lineageId, snapshot } = captured;
  await resources.existingGraphAsync(basis.canonical);
  const basisGraph = await resources.existingGraphAsync(basis.graph);
  const parents = await prepareNativeParents(read, device, input, snapshot.canonical, resources);
  if (parents.kind !== "prepared") return parents;
  const requirements = [...new Set([...basis.requirements, ...parents.parents.flatMap((row) => row.requirements)])];
  const original = mergeNativeGraphs([basisGraph, ...parents.parents.map((row) => row.graph)]);
  const normalized = await resources.views.normalizeAsync(input.originalState);
  if (normalized.digest !== (await resources.views.normalizeAsync(original)).digest)
    throw new NativeSourceUnavailable("Native child original state differs from its authenticated history");
  if (normalized.index.hasClient(input.writer.clientID))
    throw new NativeSourceUnavailable("Native child writer already occurs in its original graph");
  const preparedRequirements = new Map(parents.parents.map((row) => [row.requirement.id, row.requirement]));
  for (const id of requirements) {
    const row = readNative(read, "native-requirement", binding.itemId, id) ?? preparedRequirements.get(id);
    if (!row) throw new NativeProofUnavailable(new Error("Original child requirement is missing"));
    resources.existingBody(row.body);
    await resources.existingGraphAsync(row.graph);
  }
  const graph = await resources.graph(input.originalState, "basis");
  const id = `child:${lineageId}:${nativeHash(JSON.stringify([graph, requirements, input.family, input.writer]))}`;
  return {
    kind: "prepared" as const,
    ...captured,
    graph,
    accepted: await resources.views.covers(snapshot.canonical, input.originalState),
    preparedRequirements: parents.parents.map((row) => row.requirement),
    id,
    requirements,
    parentFacts: parents.parents.map((row) => row.fact),
  };
};
export type PreparedNativeChild = Extract<Awaited<ReturnType<typeof prepareNativeChild>>, { kind: "prepared" }>;
