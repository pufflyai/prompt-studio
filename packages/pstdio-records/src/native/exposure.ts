import type { Store } from "../store/store";
import { nativeHash } from "./binding";
import { nativeBasisPayload, verifyNativeContext } from "./context";
import type { NativeEvidenceFiles } from "./evidence-files";
import { mergeNativeGraphs, NativeGraphError } from "./graph";
import { assertNativeAdmission, finalizeNative, type NativeHostFinalize } from "./host-turn";
import { NativeOverlay, nativeFieldAddress, readNative } from "./metadata";
import type { NativeBasis, NativeSigner, NativeTransition } from "./metadata-types";
import { prepareNativeRequirements } from "./open";
import type { NativeContextOperation, NativeExposureResult } from "./operation-types";
import { catalogueNativeOrigins } from "./origins";
import { NativeProofUnavailable, NativeResources } from "./resources";
import { snapshotNativeField } from "./snapshot";
import { nativeTerminalRecord } from "./terminal";
import { type NativeDelivery, nativeOperationWitness, unavailableNative } from "./unavailable";

const pinOriginalExposure = async (resources: NativeResources, verified: ReturnType<typeof verifyNativeContext>) => {
  await resources.existingGraphAsync(verified.basis.canonical);
  await resources.existingGraphAsync(verified.basis.graph);
  if (verified.lineage.rawFrame) resources.existingRaw(verified.lineage.rawFrame);
  if (verified.lineage.draft) await resources.existingGraphAsync(verified.lineage.draft);
};

const signedExposureBasis = (
  overlay: NativeOverlay,
  row: Omit<NativeBasis, "mac">,
  signer: NativeSigner,
  generation: string,
) => {
  const old = overlay.get("native-basis", nativeFieldAddress(row.binding), row.id);
  const payload = nativeBasisPayload(old ?? { ...row, mac: "" }, generation);
  const signed = signer.sign(payload);
  if (old && old.mac !== signed.mac) throw new NativeProofUnavailable(new Error("Original exposure signature differs"));
  const basis = old ?? { ...row, mac: signed.mac };
  if (!old) overlay.put(basis);
  return { basis, signed };
};

const prepareExposureBaseline = async (
  resources: NativeResources,
  verified: ReturnType<typeof verifyNativeContext>,
  snapshot: ReturnType<typeof snapshotNativeField>,
  transitions: readonly (NativeTransition | undefined)[],
) => {
  const accepted = [snapshot.canonical];
  for (const row of transitions) {
    if (!row) throw new NativeProofUnavailable(new Error("Exposure accepted history is missing"));
    accepted.push(await resources.existingGraphAsync(row.oldAccepted));
  }
  const state = mergeNativeGraphs(accepted);
  const graph = await resources.graph(state, "basis");
  return {
    graph,
    id: `baseline:${verified.lineage.id}:${nativeHash(JSON.stringify([graph, verified.basis.canonical]))}`,
    accepted: await resources.views.covers(snapshot.canonical, state),
  };
};

/** All outbound live/recovery graphs use this prepared publication boundary. */
export const exposeNativeSource = async (
  store: Store,
  device: string,
  files: NativeEvidenceFiles,
  finalize: NativeHostFinalize,
  input: NativeContextOperation,
  signal: AbortSignal,
  operation: "snapshot" | "resume",
): Promise<NativeDelivery<NativeExposureResult>> => {
  const { context, signer, admission } = input;
  const address = nativeFieldAddress(context.binding);
  for (;;) {
    signal.throwIfAborted();
    assertNativeAdmission(admission);
    const verified = verifyNativeContext(store, device, context, signer);
    const snapshot = snapshotNativeField(store, context.binding);
    const transitions = verified.lineage.transitions.map((id) => readNative(store, "native-transition", address, id));
    const unavailable = verified.lineage.status === "retired" ? "retired" : snapshot.readiness.kind;
    if (unavailable !== "ready" && unavailable !== "provisional") {
      return unavailableNative(
        store,
        finalize,
        { operation, binding: context.binding, admission, recordIds: [] },
        signal,
        (read) => {
          const current = verifyNativeContext(read, device, context, signer);
          const now = snapshotNativeField(read, context.binding);
          return current.lineage.status === "retired" || now.readiness.kind === "retired"
            ? { kind: "retired" as const, reason: "lineage-retired", recovery: current.lineage.rawFrame }
            : { kind: "held" as const, reason: now.readiness.reason };
        },
      );
    }
    const resources = new NativeResources(files, context.binding, context.localAuthorityId, signal);
    try {
      const graph = await resources.graph(snapshot.visible, "basis");
      await pinOriginalExposure(resources, verified);
      const baseline = await prepareExposureBaseline(resources, verified, snapshot, transitions);
      const requirements = await prepareNativeRequirements(resources, snapshot, verified.source.id);
      const ids = requirements.map(({ id }) => id);
      const id = `exposure:${context.lineageId}:${nativeHash(JSON.stringify([graph, verified.basis.canonical, ids]))}`;
      const accepted = await resources.views.covers(snapshot.canonical, snapshot.visible);
      const position = snapshot.position;
      const turn = await finalizeNative(
        store,
        finalize,
        { operation, binding: context.binding, admission, recordIds: [] },
        (guard) => {
          const result = store.plan("commit", (read) => {
            resources.assertActive();
            guard.assertCurrent();
            const current = verifyNativeContext(read, device, context, signer);
            const now = snapshotNativeField(read, context.binding);
            if (current.lineage.status === "retired" || now.token !== snapshot.token)
              return { batch: {}, value: undefined };
            const overlay = new NativeOverlay(read);
            const unsigned = {
              format: 1 as const,
              type: "native-basis" as const,
              id,
              revision: 1,
              binding: context.binding,
              localAuthorityId: context.localAuthorityId,
              sourceId: current.source.id,
              graph,
              canonical: current.basis.canonical,
              position: position.appliedPos,
              accepted,
              requirements: ids,
            };
            const installed = signedExposureBasis(overlay, unsigned, signer, current.source.generation);
            const capturedBaseline = signedExposureBasis(
              overlay,
              { ...unsigned, id: baseline.id, graph: baseline.graph, accepted: baseline.accepted, requirements: [] },
              signer,
              current.source.generation,
            );
            for (const row of requirements)
              if (!overlay.get("native-requirement", context.binding.itemId, row.id)) overlay.put(row);
            catalogueNativeOrigins(
              overlay,
              context,
              current.source.id,
              capturedBaseline.basis,
              installed.basis,
              requirements,
            );
            return { batch: overlay.patch(), value: installed.signed };
          });
          return {
            value: { basis: result, token: nativeOperationWitness(store, { binding: context.binding }) },
            visibleChanges: [],
          };
        },
      );
      if (!turn.value.basis) continue;
      await store.durable();
      const result: NativeExposureResult = {
        kind: "snapshot",
        context,
        state: snapshot.visible,
        exposureBasis: turn.value.basis,
        position,
        readiness: unavailable,
        disposition: verified.lineage.status === "retired" ? "unknown" : verified.lineage.status,
      };
      resources.assertActive();
      assertNativeAdmission(admission);
      signer.assertActive();
      const current = verifyNativeContext(store, device, context, signer);
      if (
        current.lineage.status === "retired" ||
        nativeOperationWitness(store, { binding: context.binding }) !== turn.value.token
      )
        continue;
      return { value: result, witness: turn.value.token };
    } catch (error) {
      if (!(error instanceof NativeProofUnavailable) && !(error instanceof NativeGraphError)) throw error;
      return await unavailableNative(
        store,
        finalize,
        { operation, binding: context.binding, admission, recordIds: [] },
        signal,
        (read) => {
          const current = verifyNativeContext(read, device, context, signer);
          return nativeTerminalRecord(read, context.binding) || current.lineage.status === "retired"
            ? { kind: "retired" as const, reason: "source-terminal", recovery: current.lineage.rawFrame }
            : { kind: "unknown" as const, reason: "exposure-proof-unavailable", recovery: current.lineage.rawFrame };
        },
      );
    } finally {
      resources.release();
    }
  }
};
