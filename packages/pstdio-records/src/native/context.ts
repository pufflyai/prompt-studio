import type { StoreReadView } from "../store/store";
import { nativeBindingKey, nativeHash } from "./binding";
import { nativeFieldAddress, readNative } from "./metadata";
import type {
  NativeBasis,
  NativeBasisPayload,
  NativeContext,
  NativeFamilyPayload,
  NativeSigner,
} from "./metadata-types";
import { assertNativeSigner, nativeWriterId } from "./open";
import { NativeSourceUnavailable } from "./snapshot";
import { nativeNormalization } from "./span-types";
import { nativeTerminalRecord } from "./terminal";

export const nativeBasisPayload = (basis: NativeBasis, generation: string): NativeBasisPayload => ({
  format: "records-t-v1",
  binding: basis.binding,
  localAuthorityId: basis.localAuthorityId,
  sourceId: basis.sourceId,
  sourceGeneration: generation,
  basisId: basis.id,
  graph: basis.graph,
  position: basis.position,
  accepted: basis.accepted,
  requirements: basis.requirements,
});

/** Protected verification is synchronous here; the signer was hydrated by its owner before planning. */
export const verifyNativeContext = (
  read: StoreReadView,
  device: string,
  context: NativeContext,
  signer: NativeSigner,
) => {
  assertNativeSigner(context.binding, device, signer);
  const address = nativeFieldAddress(context.binding);
  const lineage = readNative(read, "native-lineage", address, context.lineageId);
  if (!lineage) throw new NativeSourceUnavailable("Unknown native lineage");
  const source = readNative(read, "native-source", context.binding.itemId, lineage.sourceId);
  const basis = readNative(read, "native-basis", address, lineage.basisId);
  if (!source || !basis || !source.active) throw new NativeSourceUnavailable("Native source is no longer active");
  if (
    nativeBindingKey(source.binding) !== nativeBindingKey(context.binding) ||
    source.localAuthorityId !== context.localAuthorityId ||
    JSON.stringify(source.issuer) !== JSON.stringify(signer.ref) ||
    context.basis.mac !== basis.mac ||
    nativeHash(JSON.stringify(context.family)) !== lineage.familyHash ||
    JSON.stringify(context.writer) !== JSON.stringify(lineage.writer)
  )
    throw new NativeSourceUnavailable("Native context identity differs");
  const received = signer.verify<NativeBasisPayload>(context.basis);
  const expected: NativeBasisPayload = {
    format: "records-t-v1",
    binding: source.binding,
    localAuthorityId: source.localAuthorityId,
    sourceId: source.id,
    sourceGeneration: source.generation,
    basisId: basis.id,
    graph: basis.graph,
    position: basis.position,
    accepted: basis.accepted,
    requirements: basis.requirements,
  };
  const family = signer.verify<NativeFamilyPayload>(context.family);
  if (
    JSON.stringify(received) !== JSON.stringify(expected) ||
    family.sourceId !== source.id ||
    family.sourceGeneration !== source.generation ||
    family.issuerId !== source.issuer.issuerId ||
    JSON.stringify(family.foundation) !== JSON.stringify(basis.canonical) ||
    nativeWriterId(context.family, context.writer.draftUUID) !== context.writer.clientID
  )
    throw new NativeSourceUnavailable("Native basis or writer declaration differs");
  if (basis.graph.normalization !== nativeNormalization || basis.canonical.normalization !== nativeNormalization)
    throw new NativeSourceUnavailable("Unsupported native graph normalization; retain its original context");
  const terminal = nativeTerminalRecord(read, context.binding);
  return { source, lineage: terminal ? { ...lineage, status: "retired" as const } : lineage, basis };
};
