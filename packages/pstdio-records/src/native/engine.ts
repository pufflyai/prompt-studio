import type { Replica } from "../engine/replica";
import type { NativeAuthorResult } from "./author";
import { nativeHash } from "./binding";
import { verifyNativeContext } from "./context";
import type { NativeEvidenceFiles } from "./evidence-files";
import { NativeGraphError } from "./graph";
import { readNative } from "./metadata";
import { type NativeOpenInput, openNativeSource } from "./open";
import { NativeOperations } from "./operations";
import { type NativeSubmitInput, nativeIntentId, nativeOriginalSave, prepareNativeAuthor } from "./preparation";
import { NativeProofUnavailable, NativeResources } from "./resources";
import { nativeSaveIdentity } from "./save-identity";
import { NativeSourceUnavailable, snapshotNativeField } from "./snapshot";
import { nativeNormalization } from "./span-types";

/** Host-private native front door. It uses the real Replica and never owns a second queue/reducer. */
export class NativeEngine {
  private readonly operations = new NativeOperations();
  constructor(private readonly input: { replica: Replica; files: NativeEvidenceFiles }) {
    if (input.replica.opts.nativeEvidence !== input.files)
      throw new NativeSourceUnavailable("Native engine must use its Replica's evidence owner");
  }

  async open(input: NativeOpenInput) {
    const operation = this.operations.begin([input.lineageId], input.signal);
    const owned = { ...input, binding: structuredClone(input.binding) };
    try {
      return await openNativeSource(
        this.input.replica.store,
        this.input.replica.device,
        this.input.files,
        owned,
        operation.signal,
      );
    } finally {
      operation.finish();
    }
  }

  private async recorded(
    owned: NativeSubmitInput,
    resources: NativeResources,
    verified: ReturnType<typeof verifyNativeContext>,
  ) {
    const { replica } = this.input;
    const previous = readNative(replica.store, "native-intent", owned.context.lineageId, nativeIntentId(owned));
    if (!previous) return undefined;
    if (previous.rawHash !== nativeHash(owned.update))
      throw new NativeSourceUnavailable("A native sequence cannot identify a different frame");
    const repeated = nativeOriginalSave(
      owned,
      `${replica.device}:n:${nativeIntentId(owned)}`,
      replica.device,
      previous.originalAt,
      verified.basis.position,
    );
    if (nativeSaveIdentity(repeated).saveHash !== previous.original.saveHash)
      throw new NativeSourceUnavailable("A native sequence cannot identify a different atomic request");
    if (verified.lineage.status === "retired")
      return { kind: "retired", reason: "lineage-retired", recovery: previous.rawFrame } satisfies NativeAuthorResult;
    const snapshot = snapshotNativeField(replica.store, owned.context.binding);
    if (snapshot.readiness.kind === "retired")
      return {
        kind: "retired",
        reason: snapshot.readiness.reason,
        recovery: previous.rawFrame,
      } satisfies NativeAuthorResult;
    // Nonterminal replay still requires its original proof; only genuine retirement bypasses hydration.
    resources.existingBody(previous.original);
    const carrier = previous.carrierId
      ? readNative(replica.store, "native-carrier", previous.carrierId, previous.carrierId)
      : undefined;
    if (carrier?.phase === "retained")
      return {
        kind: "unknown",
        reason: "original-carrier-awaits-stream-reconciliation",
        recovery: previous.rawFrame,
      } satisfies NativeAuthorResult;
    if (carrier?.outcome?.status === "unconfirmed")
      return {
        kind: "unknown",
        reason: "application-outcome-unconfirmed",
        recovery: previous.rawFrame,
      } satisfies NativeAuthorResult;
    if (snapshot.readiness.kind !== "ready")
      return {
        kind: "held",
        reason: snapshot.readiness.reason,
        recovery: previous.rawFrame,
      } satisfies NativeAuthorResult;
    if (!previous.carrierId) return undefined;
    if (previous.disposition === "ready" && previous.body && carrier?.receipt) {
      const save = resources.existingBody(previous.body);
      const receipt = owned.signer.verify(carrier.receipt);
      if (receipt.normalization !== nativeNormalization || carrier.graph.normalization !== nativeNormalization)
        throw new NativeProofUnavailable(new NativeGraphError("Unsupported native receipt normalization"));
      if (
        receipt.lineageId !== owned.context.lineageId ||
        receipt.memberSequence !== owned.memberSequence ||
        receipt.rawHash !== previous.rawHash ||
        receipt.saveHash !== nativeSaveIdentity(save).saveHash ||
        receipt.fieldGraphHash !== carrier.graph.digest
      )
        throw new NativeSourceUnavailable("Recorded native receipt differs from its stored body");
      return { kind: "ready", save, receipt: carrier.receipt } satisfies NativeAuthorResult;
    }
    return {
      kind: previous.disposition === "retired" ? "retired" : "unknown",
      reason: "existing-carrier-awaits-reconciliation",
      recovery: previous.rawFrame,
    } satisfies NativeAuthorResult;
  }

  private async recordedOrUnknown(
    owned: NativeSubmitInput,
    resources: NativeResources,
    verified: ReturnType<typeof verifyNativeContext>,
  ) {
    try {
      return await this.recorded(owned, resources, verified);
    } catch (error) {
      if (!(error instanceof NativeProofUnavailable)) throw error;
      const previous = readNative(
        this.input.replica.store,
        "native-intent",
        owned.context.lineageId,
        nativeIntentId(owned),
      );
      if (!previous) throw error;
      return {
        kind: "unknown",
        reason: "recorded-native-proof-unavailable",
        recovery: previous.rawFrame,
      } satisfies NativeAuthorResult;
    }
  }

  async submit(input: NativeSubmitInput) {
    const operation = this.operations.begin([input.context.lineageId], input.signal);
    const owned: NativeSubmitInput = {
      ...input,
      context: structuredClone(input.context),
      changes: input.changes ? structuredClone(input.changes) : undefined,
    };
    const { replica, files } = this.input;
    const at = Date.now();
    try {
      for (;;) {
        operation.assertActive();
        const verified = verifyNativeContext(replica.store, replica.device, owned.context, owned.signer);
        const resources = new NativeResources(
          files,
          owned.context.binding,
          owned.context.localAuthorityId,
          operation.signal,
        );
        try {
          const known = await this.recordedOrUnknown(owned, resources, verified);
          if (known) {
            await replica.store.durable();
            operation.assertActive();
            return known;
          }
          const prepared = await prepareNativeAuthor(replica.store, replica.device, owned, resources, at);
          const result = replica.nativeCommit(prepared);
          if (result.kind === "needs-preparation") continue;
          await replica.store.durable();
          operation.assertActive();
          return structuredClone(result);
        } finally {
          resources.release();
        }
      }
    } finally {
      operation.finish();
    }
  }

  close() {
    return this.operations.close();
  }
}
