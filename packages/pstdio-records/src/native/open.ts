import { canonicalOf } from "../engine/state";
import type { Store } from "../store/store";
import { type NativeFieldBinding, nativeAuthorityId, nativeEvidenceScope, nativeHash } from "./binding";
import type { NativeEvidenceFiles } from "./evidence-files";
import {
  assertNativeAdmission,
  finalizeNative,
  type NativeHostFinalize,
  type NativeSourceAdmission,
} from "./host-turn";
import { NativeOverlay, nativeFieldAddress, readNative } from "./metadata";
import type {
  NativeBasis,
  NativeBasisPayload,
  NativeContext,
  NativeFamilyPayload,
  NativeLineage,
  NativeRequirement,
  NativeSigner,
  NativeSource,
} from "./metadata-types";
import { NativeResources } from "./resources";
import { assertNativeExposure, NativeSourceUnavailable, snapshotNativeField } from "./snapshot";
import { observeNativeTerminal } from "./terminal";

export interface NativeOpenInput {
  admission: NativeSourceAdmission;
  binding: NativeFieldBinding;
  signer: NativeSigner;
  lineageId: string;
  draftUUID: string;
  familyId: string;
  signal?: AbortSignal;
}
export const nativeWriterId = (family: { body: string; mac: string }, draftUUID: string) =>
  2 ** 32 +
  Number(BigInt(`0x${nativeHash(JSON.stringify([family, draftUUID])).slice(0, 14)}`) % BigInt(2 ** 53 - 2 ** 32));

export const assertNativeSigner = (binding: NativeFieldBinding, device: string, signer: NativeSigner) => {
  signer.assertActive();
  const localAuthorityId = nativeAuthorityId(signer.ref.homeId, binding.spaceKey, device);
  if (
    localAuthorityId !== signer.ref.localAuthorityId ||
    nativeEvidenceScope({ field: binding, localAuthorityId }) !== signer.ref.scopeId
  )
    throw new NativeSourceUnavailable("Native signer belongs to a different authority or field");
};

export const prepareNativeRequirements = async (
  resources: NativeResources,
  snapshot: ReturnType<typeof snapshotNativeField>,
  sourceId: string,
) => {
  const requirements: NativeRequirement[] = [];
  for (const producer of snapshot.producers) {
    if (await resources.views.covers(snapshot.canonical, producer.graph)) continue;
    const graph = await resources.graph(producer.graph);
    const body = await resources.body(producer.save);
    requirements.push({
      format: 1,
      type: "native-requirement",
      id: nativeHash(JSON.stringify([sourceId, snapshot.epoch, producer.save.id, body.saveHash, graph.file.sha256])),
      revision: 1,
      binding: resources.binding,
      localAuthorityId: resources.localAuthorityId,
      producer: producer.save.id,
      aliases: [...(producer.save.supersedes ?? [])],
      graph,
      body,
      status: "pending",
    });
  }
  return requirements;
};

const assertNewWriter = (
  overlay: NativeOverlay,
  address: string,
  lineageId: string,
  clientID: number,
  present: boolean,
) => {
  if (overlay.get("native-lineage", address, lineageId))
    throw new NativeSourceUnavailable("An existing lineage must resume with its original context");
  if (present || overlay.rows("native-lineage", address).some((row) => row.writer.clientID === clientID))
    throw new NativeSourceUnavailable("Native writer identity is already registered");
};

export const openNativeSource = async (
  store: Store,
  device: string,
  files: NativeEvidenceFiles,
  input: NativeOpenInput,
  signal: AbortSignal,
  finalize: NativeHostFinalize,
) => {
  const { binding, signer } = input;
  assertNativeSigner(binding, device, signer);
  if (!input.lineageId || !input.familyId || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.draftUUID))
    throw new NativeSourceUnavailable("Native open requires explicit lineage, family and draft UUID identities");
  const sourceId = signer.ref.scopeId;
  const address = nativeFieldAddress(binding);
  const lineageId = nativeHash(JSON.stringify([sourceId, input.lineageId]));
  const basisId = crypto.randomUUID();
  for (;;) {
    signal.throwIfAborted();
    let snapshot: ReturnType<typeof snapshotNativeField> | undefined = snapshotNativeField(store, binding);
    if (canonicalOf(store.get(binding.itemId))?.deleted) {
      await finalizeNative(
        store,
        finalize,
        { operation: "open", binding, admission: input.admission, recordIds: [] },
        (guard) => ({
          value: store.plan("commit", (read) => {
            guard.assertCurrent();
            const overlay = new NativeOverlay(read);
            observeNativeTerminal(overlay, binding, canonicalOf(read.get(binding.itemId)), read.meta().epoch);
            return { batch: overlay.patch(), value: undefined };
          }),
          visibleChanges: [],
        }),
      );
      await store.durable();
    }
    assertNativeExposure(snapshot);
    const previous = readNative(store, "native-source", binding.itemId, sourceId);
    if (previous && (!previous.active || JSON.stringify(previous.issuer) !== JSON.stringify(signer.ref)))
      throw new NativeSourceUnavailable("Native source or issuer is no longer current");
    const source: NativeSource = previous ?? {
      format: 1,
      type: "native-source",
      id: sourceId,
      revision: 1,
      binding,
      localAuthorityId: signer.ref.localAuthorityId,
      generation: crypto.randomUUID(),
      active: true,
      issuer: structuredClone(signer.ref),
    };
    const resources = new NativeResources(files, binding, source.localAuthorityId, signal);
    try {
      const canonical = await resources.graph(snapshot.canonical, "basis");
      const graph = await resources.graph(snapshot.visible, "basis");
      const requirements = await prepareNativeRequirements(resources, snapshot, sourceId);
      const accepted =
        snapshot.readiness.kind === "ready" && (await resources.views.covers(snapshot.canonical, snapshot.visible));
      const position = snapshot.position.appliedPos;
      const familyPayload: NativeFamilyPayload = {
        format: "records-t-v1",
        sourceId,
        sourceGeneration: source.generation,
        issuerId: source.issuer.issuerId,
        familyId: input.familyId,
        foundation: canonical,
      };
      const family = signer.sign(familyPayload);
      const writer = { draftUUID: input.draftUUID, clientID: nativeWriterId(family, input.draftUUID) };
      const writerPresent = (await resources.views.normalizeAsync(snapshot.visible)).index.hasClient(writer.clientID);
      const basisPayload: NativeBasisPayload = {
        format: "records-t-v1",
        binding,
        localAuthorityId: source.localAuthorityId,
        sourceId,
        sourceGeneration: source.generation,
        basisId,
        graph,
        position,
        accepted,
        requirements: requirements.map((requirement) => requirement.id),
      };
      const readToken = snapshot.token;
      const state = snapshot.visible;
      // The finalizer needs these facts, not the preparation's pending/canonical/proof bodies.
      snapshot = undefined;
      resources.views.clear();
      const turn = await finalizeNative(
        store,
        finalize,
        { operation: "open", binding, admission: input.admission, recordIds: [] },
        (guard) => ({
          value: store.plan("commit", (read) => {
            guard.assertCurrent();
            resources.assertActive();
            assertNativeSigner(binding, device, signer);
            const current = snapshotNativeField(read, binding);
            assertNativeExposure(current);
            if (current.token !== readToken) return { batch: {}, value: undefined };
            const overlay = new NativeOverlay(read);
            assertNewWriter(overlay, address, lineageId, writer.clientID, writerPresent);
            const signedBasis = signer.sign(basisPayload);
            const basis: NativeBasis = {
              format: 1,
              type: "native-basis",
              id: basisId,
              binding,
              localAuthorityId: source.localAuthorityId,
              revision: 1,
              sourceId,
              graph,
              canonical,
              position,
              accepted,
              requirements: requirements.map((requirement) => requirement.id),
              mac: signedBasis.mac,
            };
            const lineage: NativeLineage = {
              format: 1,
              type: "native-lineage",
              id: lineageId,
              binding,
              localAuthorityId: source.localAuthorityId,
              revision: 1,
              sourceId,
              lineageId: input.lineageId,
              basisId,
              familyHash: nativeHash(JSON.stringify(family)),
              writer,
              sequence: 0,
              rawHash: null,
              status: "active",
              completionRequirements: [],
              latestCarrier: null,
              transitions: [],
            };
            overlay.put(source);
            overlay.put(basis);
            overlay.put(lineage);
            for (const requirement of requirements)
              if (!overlay.get("native-requirement", binding.itemId, requirement.id)) overlay.put(requirement);
            const context: NativeContext = {
              format: "records-t-v1",
              binding,
              localAuthorityId: source.localAuthorityId,
              lineageId,
              basis: signedBasis,
              family,
              writer,
            };
            return { batch: overlay.patch(), value: { context, state } };
          }),
          visibleChanges: [],
        }),
      );
      const result = turn.value;
      if (!result) continue;
      await store.durable();
      resources.assertActive();
      assertNativeAdmission(input.admission);
      assertNativeSigner(binding, device, signer);
      return result;
    } finally {
      resources.release();
    }
  }
};
