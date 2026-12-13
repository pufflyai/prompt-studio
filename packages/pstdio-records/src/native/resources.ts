import type { Save } from "../core/types";
import type { NativeFieldBinding } from "./binding";
import {
  type NativeConditionReference,
  type NativeConditionWitness,
  nativeConditionReadHash,
} from "./condition-witness";
import type { NativeEvidenceFiles } from "./evidence-files";
import { NativeEvidenceUnavailable } from "./evidence-types";
import { NativeGraphError, normalizeNativeGraph } from "./graph";
import { NativeGraphViews } from "./graph-views";
import type { NativeBodyReference, NativeGraphReference } from "./metadata-types";
import { NativeOwnerBusyError, NativeOwnerClosedError } from "./operations";
import { nativeSaveIdentity } from "./save-identity";
import { nativeNormalization } from "./span-types";

export class NativeProofUnavailable extends Error {
  constructor(cause: unknown) {
    super("Native proof is unavailable; retain its references and draft", { cause });
  }
}
const unavailable = (error: unknown) =>
  error instanceof NativeEvidenceUnavailable ||
  error instanceof NativeOwnerBusyError ||
  error instanceof NativeOwnerClosedError;

const assertNormalization = (ref: NativeGraphReference) => {
  if (ref.normalization !== nativeNormalization)
    throw new NativeGraphError("Unsupported native graph normalization; retain its original evidence");
};

/** Owns the leases of one native preparation; the home file owner outlives this bundle. */
export class NativeResources {
  private readonly leases: { release(): void; assertActive(): void }[] = [];
  private released = false;
  readonly views: NativeGraphViews;
  constructor(
    readonly files: NativeEvidenceFiles,
    readonly binding: NativeFieldBinding,
    readonly localAuthorityId: string,
    readonly signal: AbortSignal,
  ) {
    this.views = new NativeGraphViews(signal);
  }

  private assertOpen() {
    this.signal.throwIfAborted();
    if (this.released) {
      this.views.clear();
      throw new NativeOwnerClosedError();
    }
  }

  private pinPrepared(lease: Awaited<ReturnType<NativeEvidenceFiles["prepare"]>>) {
    try {
      this.assertOpen();
      const pin = this.files.pinSync(
        { field: this.binding, localAuthorityId: this.localAuthorityId },
        lease.ref,
        this.signal,
      );
      this.leases.push(pin);
      return pin.ref;
    } finally {
      lease.release();
    }
  }

  async graph(state: string, kind: "basis" | "graph" = "graph") {
    this.assertOpen();
    const graph = await this.views.normalizeAsync(state);
    this.assertOpen();
    const lease = await this.files.prepare(
      { field: this.binding, localAuthorityId: this.localAuthorityId },
      kind,
      Buffer.from(state),
      this.signal,
    );
    const ref: NativeGraphReference = {
      normalization: graph.normalization,
      file: this.pinPrepared(lease),
      digest: graph.digest,
    };
    return ref;
  }

  async raw(update: string) {
    this.assertOpen();
    const lease = await this.files.prepare(
      { field: this.binding, localAuthorityId: this.localAuthorityId },
      "raw-frame",
      Buffer.from(update),
      this.signal,
    );
    return this.pinPrepared(lease);
  }

  async body(save: Save) {
    this.assertOpen();
    const value = nativeSaveIdentity(save);
    const lease = await this.files.prepare(
      { field: this.binding, localAuthorityId: this.localAuthorityId },
      "completed-save",
      Buffer.from(value.encoded),
      this.signal,
    );
    const ref: NativeBodyReference = {
      file: this.pinPrepared(lease),
      saveHash: value.saveHash,
      changesHash: value.changesHash,
    };
    return ref;
  }

  async condition(witness: NativeConditionWitness) {
    this.assertOpen();
    const lease = await this.files.prepare(
      { field: this.binding, localAuthorityId: this.localAuthorityId },
      "condition-witness",
      Buffer.from(JSON.stringify(witness)),
      this.signal,
    );
    return {
      file: this.pinPrepared(lease),
      bodyHash: witness.bodyHash,
      readHash: nativeConditionReadHash(witness),
      epoch: witness.epoch,
    } satisfies NativeConditionReference;
  }

  async snapshot(payload: Uint8Array) {
    this.assertOpen();
    const lease = await this.files.prepare(
      { field: this.binding, localAuthorityId: this.localAuthorityId },
      "transition-snapshot",
      payload,
      this.signal,
    );
    return this.pinPrepared(lease);
  }

  existingCondition(ref: NativeConditionReference) {
    try {
      this.assertOpen();
      const lease = this.files.pinSync(
        { field: this.binding, localAuthorityId: this.localAuthorityId },
        ref.file,
        this.signal,
      );
      this.leases.push(lease);
      const witness: NativeConditionWitness = JSON.parse(Buffer.from(lease.read()).toString("utf8"));
      if (
        ref.file.kind !== "condition-witness" ||
        witness.bodyHash !== ref.bodyHash ||
        witness.epoch !== ref.epoch ||
        nativeConditionReadHash(witness) !== ref.readHash
      )
        throw new NativeEvidenceUnavailable(new Error("Native conditional witness identity differs"));
      return witness;
    } catch (error) {
      if (unavailable(error) || error instanceof SyntaxError) throw new NativeProofUnavailable(error);
      throw error;
    }
  }

  private graphState(ref: NativeGraphReference) {
    this.assertOpen();
    assertNormalization(ref);
    if (ref.file.kind !== "basis" && ref.file.kind !== "graph")
      throw new NativeEvidenceUnavailable(new Error("Native graph reference has another purpose"));
    const lease = this.files.pinSync(
      { field: this.binding, localAuthorityId: this.localAuthorityId },
      ref.file,
      this.signal,
    );
    this.leases.push(lease);
    return Buffer.from(lease.read()).toString("utf8");
  }

  existingGraph(ref: NativeGraphReference) {
    try {
      const state = this.graphState(ref);
      if (this.views.normalize(state).digest !== ref.digest)
        throw new NativeEvidenceUnavailable(new Error("Native graph identity mismatch"));
      return state;
    } catch (error) {
      if (unavailable(error) || error instanceof NativeGraphError) throw new NativeProofUnavailable(error);
      throw error;
    }
  }

  async existingGraphAsync(ref: NativeGraphReference) {
    try {
      const expected = structuredClone(ref);
      // Scope, purpose, version and fresh file checksum are validated even on a normalization-cache hit.
      const state = this.graphState(expected);
      if ((await this.views.normalizeAsync(state)).digest !== expected.digest)
        throw new NativeEvidenceUnavailable(new Error("Native graph identity mismatch"));
      this.assertOpen();
      return state;
    } catch (error) {
      if (unavailable(error) || error instanceof NativeGraphError) throw new NativeProofUnavailable(error);
      throw error;
    }
  }

  existingBody(ref: NativeBodyReference) {
    try {
      this.assertOpen();
      const lease = this.files.pinSync(
        { field: this.binding, localAuthorityId: this.localAuthorityId },
        ref.file,
        this.signal,
      );
      this.leases.push(lease);
      const body: Save = JSON.parse(Buffer.from(lease.read()).toString("utf8"));
      const identity = nativeSaveIdentity(body);
      if (identity.saveHash !== ref.saveHash || identity.changesHash !== ref.changesHash)
        throw new NativeEvidenceUnavailable(new Error("Native body identity mismatch"));
      return body;
    } catch (error) {
      if (unavailable(error) || error instanceof SyntaxError) throw new NativeProofUnavailable(error);
      throw error;
    }
  }

  existingRaw(ref: import("./evidence-types").NativeEvidenceRef) {
    try {
      this.assertOpen();
      if (ref.kind !== "raw-frame") throw new NativeEvidenceUnavailable(new Error("Expected original raw frame"));
      const lease = this.files.pinSync(
        { field: this.binding, localAuthorityId: this.localAuthorityId },
        ref,
        this.signal,
      );
      this.leases.push(lease);
      return Buffer.from(lease.read()).toString("utf8");
    } catch (error) {
      if (unavailable(error)) throw new NativeProofUnavailable(error);
      throw error;
    }
  }

  assertActive() {
    this.assertOpen();
    for (const lease of this.leases) lease.assertActive();
  }

  release() {
    this.released = true;
    this.views.clear();
    for (const lease of this.leases.splice(0)) lease.release();
  }
}

export const readNativeGraph = (
  files: NativeEvidenceFiles | undefined,
  binding: NativeFieldBinding,
  localAuthorityId: string,
  ref: NativeGraphReference,
) => {
  if (!files) throw new NativeProofUnavailable(new Error("Native file owner is not attached"));
  try {
    assertNormalization(ref);
    const lease = files.leaseSync({ field: binding, localAuthorityId }, ref.file);
    try {
      const state = Buffer.from(lease.read()).toString("utf8");
      if (normalizeNativeGraph(state).digest !== ref.digest)
        throw new NativeEvidenceUnavailable(new Error("Native graph identity mismatch"));
      return state;
    } finally {
      lease.release();
    }
  } catch (error) {
    if (unavailable(error) || error instanceof NativeGraphError) throw new NativeProofUnavailable(error);
    throw error;
  }
};

export const readNativeBody = (
  files: NativeEvidenceFiles | undefined,
  binding: NativeFieldBinding,
  localAuthorityId: string,
  ref: NativeBodyReference,
) => {
  if (!files) throw new NativeProofUnavailable(new Error("Native file owner is not attached"));
  try {
    const lease = files.leaseSync({ field: binding, localAuthorityId }, ref.file);
    try {
      const body: Save = JSON.parse(Buffer.from(lease.read()).toString("utf8"));
      const identity = nativeSaveIdentity(body);
      if (identity.saveHash !== ref.saveHash || identity.changesHash !== ref.changesHash)
        throw new NativeEvidenceUnavailable(new Error("Native body identity mismatch"));
      return body;
    } finally {
      lease.release();
    }
  } catch (error) {
    if (unavailable(error) || error instanceof SyntaxError) throw new NativeProofUnavailable(error);
    throw error;
  }
};
