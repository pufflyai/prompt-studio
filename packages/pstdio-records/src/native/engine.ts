import type { Replica } from "../engine/replica";
import { type NativeFieldBinding, nativeAuthorityId, nativeBindingKey, nativeEvidenceScope } from "./binding";
import type { NativeEvidenceFiles } from "./evidence-files";
import { exposeNativeSource } from "./exposure";
import type { NativeSourceAdmission } from "./host-turn";
import { assertNativeAdmission, type NativeHostFinalize } from "./host-turn";
import { nativeFieldAddress, readNative } from "./metadata";
import type { NativeSigner } from "./metadata-types";
import { type NativeOpenInput, openNativeSource } from "./open";
import type { NativeChildRegistration, NativeContextOperation, NativeExposureResult } from "./operation-types";
import { NativeOperations } from "./operations";
import type { NativeSubmitInput } from "./preparation";
import { nativeReplyWitness } from "./reply";
import { registerNativeChild } from "./resume";
import { assertNativeExposure, NativeSourceUnavailable, snapshotNativeField } from "./snapshot";
import { submitNativeSource } from "./submit";
import { nativeTerminalRecord } from "./terminal";
import { nativeOperationWitness, unavailableNative } from "./unavailable";

/** Host-private native front door. It uses the real Replica and never owns a second queue/reducer. */
export class NativeEngine {
  private readonly operations = new NativeOperations();
  constructor(private readonly input: { replica: Replica; files: NativeEvidenceFiles; finalize: NativeHostFinalize }) {
    if (typeof input.finalize !== "function")
      throw new NativeSourceUnavailable("Native engine requires its host finalizer");
    if (input.replica.opts.nativeEvidence !== input.files)
      throw new NativeSourceUnavailable("Native engine must use its Replica's evidence owner");
  }

  /** Locate a protected key by the durable source. Opening rechecks this identity after key retrieval. */
  issuerFor(binding: NativeFieldBinding, homeId: string, admission: NativeSourceAdmission) {
    const operation = this.operations.begin([], admission.signal);
    try {
      assertNativeAdmission(admission);
      const { device: replicaId, store } = this.input.replica;
      const localAuthorityId = nativeAuthorityId(homeId, binding.spaceKey, replicaId);
      const key = nativeEvidenceScope({ localAuthorityId, field: binding });
      const source = readNative(store, "native-source", binding.itemId, key);
      if (
        source &&
        (!source.active ||
          source.localAuthorityId !== localAuthorityId ||
          nativeBindingKey(source.binding) !== nativeBindingKey(binding))
      )
        throw new NativeSourceUnavailable("Native source is retired or belongs to another field");
      if (!source) assertNativeExposure(snapshotNativeField(store, binding));
      operation.assertActive();
      return { replicaId, issuer: source && structuredClone(source.issuer) };
    } finally {
      operation.finish();
    }
  }

  async open(input: NativeOpenInput) {
    assertNativeAdmission(input.admission);
    const operation = this.operations.begin(
      [input.lineageId],
      AbortSignal.any([input.admission.signal, ...(input.signal ? [input.signal] : [])]),
    );
    const owned = { ...input, binding: structuredClone(input.binding) };
    try {
      const opened = await openNativeSource(
        this.input.replica.store,
        this.input.replica.device,
        this.input.files,
        owned,
        operation.signal,
        this.input.finalize,
      );
      for (;;) {
        const delivery = await exposeNativeSource(
          this.input.replica.store,
          this.input.replica.device,
          this.input.files,
          this.input.finalize,
          { context: opened.context, signer: owned.signer, admission: owned.admission },
          operation.signal,
          "snapshot",
        );
        const exposed = delivery.value;
        this.assertDelivery(operation, owned.signer, owned.admission);
        if (nativeOperationWitness(this.input.replica.store, owned) !== delivery.witness) continue;
        if (exposed.kind !== "snapshot") throw new NativeSourceUnavailable(exposed.reason);
        return {
          context: exposed.context,
          state: exposed.state,
          exposureBasis: exposed.exposureBasis,
          position: exposed.position,
          readiness: exposed.readiness,
          disposition: exposed.disposition,
        };
      }
    } finally {
      operation.finish();
    }
  }

  private assertDelivery(
    operation: ReturnType<NativeOperations["begin"]>,
    signer: NativeSigner,
    admission: NativeSourceAdmission,
  ) {
    operation.assertActive();
    signer.assertActive();
    assertNativeAdmission(admission);
  }

  async submit(input: NativeSubmitInput) {
    assertNativeAdmission(input.admission);
    const operation = this.operations.begin(
      [input.context.lineageId],
      AbortSignal.any([input.admission.signal, ...(input.signal ? [input.signal] : [])]),
    );
    const owned = {
      ...input,
      context: structuredClone(input.context),
      changes: input.changes && structuredClone(input.changes),
    };
    try {
      for (;;) {
        const delivery = await submitNativeSource(this.input, owned, operation.signal);
        this.assertDelivery(operation, owned.signer, owned.admission);
        if (nativeReplyWitness(this.input.replica.store, this.input.replica.device, owned) !== delivery.witness)
          continue;
        return delivery.value;
      }
    } finally {
      operation.finish();
    }
  }

  private async expose(input: NativeContextOperation, kind: "snapshot" | "resume"): Promise<NativeExposureResult> {
    const operation = this.operations.begin([input.context.lineageId], input.admission.signal);
    const owned = { ...input, context: structuredClone(input.context) };
    try {
      for (;;) {
        assertNativeAdmission(input.admission);
        const registered = readNative(
          this.input.replica.store,
          "native-lineage",
          nativeFieldAddress(owned.context.binding),
          owned.context.lineageId,
        );
        const delivery = registered
          ? await exposeNativeSource(
              this.input.replica.store,
              this.input.replica.device,
              this.input.files,
              this.input.finalize,
              owned,
              operation.signal,
              kind,
            )
          : await unavailableNative(
              this.input.replica.store,
              this.input.finalize,
              { operation: kind, binding: owned.context.binding, admission: owned.admission, recordIds: [] },
              operation.signal,
              (read) => {
                owned.signer.assertActive();
                return nativeTerminalRecord(read, owned.context.binding)
                  ? { kind: "retired" as const, reason: "source-terminal" }
                  : { kind: "unknown" as const, reason: "original-lineage-unavailable" };
              },
            );
        this.assertDelivery(operation, owned.signer, owned.admission);
        if (nativeOperationWitness(this.input.replica.store, owned.context) !== delivery.witness) continue;
        return delivery.value;
      }
    } finally {
      operation.finish();
    }
  }

  resume(input: NativeContextOperation) {
    return this.expose(input, "resume");
  }
  snapshot(input: NativeContextOperation) {
    return this.expose(input, "snapshot");
  }

  async registerChild(input: NativeChildRegistration) {
    const operation = this.operations.begin([input.lineageId], input.admission.signal);
    const owned = {
      ...input,
      basis: structuredClone(input.basis),
      family: structuredClone(input.family),
      writer: structuredClone(input.writer),
      parents: structuredClone(input.parents),
    };
    try {
      const binding = owned.signer.verify(owned.basis).binding;
      for (;;) {
        assertNativeAdmission(owned.admission);
        const delivery = await registerNativeChild(
          this.input.replica.store,
          this.input.replica.device,
          this.input.files,
          this.input.finalize,
          owned,
          operation.signal,
        );
        this.assertDelivery(operation, owned.signer, owned.admission);
        if (nativeOperationWitness(this.input.replica.store, { binding }) !== delivery.witness) continue;
        return delivery.value;
      }
    } finally {
      operation.finish();
    }
  }

  close() {
    return this.operations.close();
  }
}
