import type { Replica } from "../engine/replica";
import type { Store } from "../store/store";
import type { NativeAuthorResult } from "./author";
import { nativeHash } from "./binding";
import { verifyNativeContext } from "./context";
import type { NativeEvidenceFiles } from "./evidence-files";
import { NativeGraphError } from "./graph";
import { assertNativeAdmission, finalizeNative, type NativeHostFinalize, type NativeMutation } from "./host-turn";
import { readNative } from "./metadata";
import { type NativeSubmitInput, nativeIntentId, nativeOriginalSave, prepareNativeAuthor } from "./preparation";
import { nativeReplyWitness } from "./reply";
import { NativeProofUnavailable, NativeResources } from "./resources";
import { nativeSaveIdentity } from "./save-identity";
import { NativeSourceUnavailable, snapshotNativeField } from "./snapshot";
import { nativeNormalization } from "./span-types";

interface Host {
  replica: Replica;
  files: NativeEvidenceFiles;
  finalize: NativeHostFinalize;
}
const captureReply = (capture: () => string) => {
  try {
    return { kind: "captured" as const, witness: capture() };
  } catch (error) {
    return { kind: "failed" as const, error };
  }
};
const settleReply = async (store: Store, capture: ReturnType<typeof captureReply>) => {
  try {
    await store.durable();
  } catch (durability) {
    if (capture.kind === "failed" && capture.error !== durability)
      throw new AggregateError([capture.error, durability], "Native reply capture and durability failed");
    throw durability;
  }
  if (capture.kind === "failed") throw capture.error;
  return capture.witness;
};

/** A single borrowed operation. No second queue, Replica, Store or lifetime owner. */
class NativeSubmission {
  constructor(private readonly input: Host) {}
  private recorded(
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

  private recordedOrUnknown(
    owned: NativeSubmitInput,
    resources: NativeResources,
    verified: ReturnType<typeof verifyNativeContext>,
  ) {
    try {
      return this.recorded(owned, resources, verified);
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

  async run(input: NativeSubmitInput, signal: AbortSignal) {
    const owned: NativeSubmitInput = {
      ...input,
      context: structuredClone(input.context),
      changes: input.changes ? structuredClone(input.changes) : undefined,
    };
    const { replica, files } = this.input;
    const at = Date.now();
    for (;;) {
      signal.throwIfAborted();
      const verified = verifyNativeContext(replica.store, replica.device, owned.context, owned.signer);
      const resources = new NativeResources(files, owned.context.binding, owned.context.localAuthorityId, signal);
      try {
        const known = this.recordedOrUnknown(owned, resources, verified);
        const prepared = known
          ? undefined
          : await prepareNativeAuthor(replica.store, replica.device, owned, resources, at);
        const recordIds =
          prepared?.kind === "prepared"
            ? [...new Set(resources.existingBody(prepared.body).changes.map(({ id }) => id))]
            : [];
        const turn = await finalizeNative(
          replica.store,
          this.input.finalize,
          {
            operation: "submit",
            binding: owned.context.binding,
            admission: owned.admission,
            recordIds,
          },
          (guard) => {
            let mutation: NativeMutation<NativeAuthorResult> & { afterWrite?: { error: unknown } };
            if (prepared) mutation = replica.nativeCommit(prepared, guard);
            else
              mutation = {
                value: replica.store.plan("commit", (read) => {
                  guard.assertCurrent();
                  resources.assertActive();
                  const current = verifyNativeContext(read, replica.device, owned.context, owned.signer);
                  return {
                    batch: {},
                    value: this.recordedOrUnknown(owned, resources, current) ?? {
                      kind: "needs-preparation" as const,
                    },
                  };
                }),
                visibleChanges: [],
              };
            const capture = mutation.afterWrite
              ? { kind: "failed" as const, error: mutation.afterWrite.error }
              : captureReply(() => nativeReplyWitness(replica.store, replica.device, owned));
            return { value: { result: mutation.value, capture }, visibleChanges: mutation.visibleChanges };
          },
        );
        const witness = await settleReply(replica.store, turn.value.capture);
        if (turn.value.result.kind === "needs-preparation") continue;
        const reply = structuredClone(turn.value.result);
        signal.throwIfAborted();
        resources.assertActive();
        owned.signer.assertActive();
        assertNativeAdmission(owned.admission);
        if (nativeReplyWitness(replica.store, replica.device, owned) !== witness) continue;
        return { value: reply, witness };
      } finally {
        resources.release();
      }
    }
  }
}

export const submitNativeSource = (host: Host, input: NativeSubmitInput, signal: AbortSignal) =>
  new NativeSubmission(host).run(input, signal);
