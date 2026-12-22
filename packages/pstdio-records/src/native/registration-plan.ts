import type { StoreReadView } from "../store/store";
import { nativeHash } from "./binding";
import { nativeBasisPayload, verifyNativeContext } from "./context";
import type { NativeMutationGuard } from "./host-turn";
import { NativeOverlay, readNative } from "./metadata";
import type { NativeContext, NativeLineage } from "./metadata-types";
import { assertNativeSigner } from "./open";
import type { NativeChildRegistration } from "./operation-types";
import { captureNativeChildViewOwner, type PreparedNativeChild } from "./registration-proof";
import type { NativeResources } from "./resources";
import { NativeSourceUnavailable, snapshotNativeField } from "./snapshot";
import { nativeTerminalRecord } from "./terminal";

const parentsCurrent = (
  read: StoreReadView,
  device: string,
  input: NativeChildRegistration,
  prepared: PreparedNativeChild,
) => {
  for (const fact of prepared.parentFacts) {
    verifyNativeContext(read, device, fact.context, input.signer);
    const current = readNative(
      read,
      "native-intent",
      fact.context.lineageId,
      nativeHash(JSON.stringify([fact.context.lineageId, fact.sequence])),
    );
    if (
      JSON.stringify(current) !== JSON.stringify(fact.intent) ||
      JSON.stringify(readNative(read, "native-carrier", fact.carrier.id, fact.carrier.id)) !==
        JSON.stringify(fact.carrier)
    )
      return false;
  }
  return true;
};
const existingChild = (overlay: NativeOverlay, input: NativeChildRegistration, prepared: PreparedNativeChild) => {
  const existing = overlay.get("native-lineage", prepared.address, prepared.lineageId);
  if (
    existing &&
    (existing.basisId !== prepared.id ||
      existing.familyHash !== nativeHash(JSON.stringify(input.family)) ||
      JSON.stringify(existing.writer) !== JSON.stringify(input.writer))
  )
    throw new NativeSourceUnavailable("Native child identity already has another original registration");
  if (
    !existing &&
    overlay.rows("native-lineage", prepared.address).some((row) => row.writer.clientID === input.writer.clientID)
  )
    throw new NativeSourceUnavailable("Native child writer identity is already registered");
  return existing;
};

export const planNativeChild = (
  read: StoreReadView,
  device: string,
  input: NativeChildRegistration,
  prepared: PreparedNativeChild,
  resources: NativeResources,
  guard: NativeMutationGuard,
) => {
  const { binding, source, basis, graph, id, lineageId, requirements } = prepared;
  resources.assertActive();
  guard.assertCurrent();
  assertNativeSigner(binding, device, input.signer);
  if (snapshotNativeField(read, binding).token !== prepared.snapshot.token) return { batch: {}, value: undefined };
  if (nativeTerminalRecord(read, binding))
    return { batch: {}, value: { kind: "retired" as const, reason: "source-terminal" } };
  const viewOwner = captureNativeChildViewOwner(read, device, input, source, basis);
  if (!viewOwner || JSON.stringify(viewOwner) !== JSON.stringify(prepared.viewOwner))
    return { batch: {}, value: undefined };
  if (!parentsCurrent(read, device, input, prepared)) return { batch: {}, value: undefined };
  const overlay = new NativeOverlay(read);
  const existing = existingChild(overlay, input, prepared);
  const childBasis = existing
    ? readNative(read, "native-basis", prepared.address, existing.basisId)
    : { ...basis, id, revision: 1, graph, canonical: basis.canonical, requirements, accepted: prepared.accepted };
  if (!childBasis) throw new NativeSourceUnavailable("Original registered child basis is unavailable");
  const signed = input.signer.sign(nativeBasisPayload(childBasis, source.generation));
  if (!existing) {
    for (const row of prepared.preparedRequirements)
      if (!overlay.get("native-requirement", binding.itemId, row.id)) overlay.put(row);
    overlay.put({ ...childBasis, mac: signed.mac });
    const lineage: NativeLineage = {
      format: 1,
      type: "native-lineage",
      id: lineageId,
      revision: 1,
      binding,
      localAuthorityId: source.localAuthorityId,
      sourceId: source.id,
      lineageId: input.lineageId,
      basisId: id,
      familyHash: nativeHash(JSON.stringify(input.family)),
      writer: input.writer,
      sequence: 0,
      rawHash: null,
      status: "active",
      completionRequirements: [],
      latestCarrier: null,
      transitions: [],
    };
    overlay.put(lineage);
  }
  const context: NativeContext = {
    format: "records-t-v1",
    binding,
    localAuthorityId: source.localAuthorityId,
    lineageId,
    basis: signed,
    family: input.family,
    writer: input.writer,
  };
  return { batch: overlay.patch(), value: { kind: "registered" as const, context } };
};
