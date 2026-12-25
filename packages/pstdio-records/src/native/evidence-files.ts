import { type NativeEvidenceScope, nativeEvidenceScope } from "./binding";
import { assertEvidenceRef, decodeEvidence, encodeEvidence } from "./evidence-codec";
import { createNativeEvidenceIO } from "./evidence-io";
import {
  type NativeEvidenceEntry,
  type NativeEvidenceIO,
  type NativeEvidenceKind,
  type NativeEvidenceRef,
  type NativeEvidenceRoots,
  NativeEvidenceUnavailable,
  nativeEvidenceKey,
} from "./evidence-types";
import { NativeOperations } from "./operations";

export class NativeEvidenceFiles {
  private readonly operations = new NativeOperations();
  private readonly io: NativeEvidenceIO;

  constructor(storageRoot: string, io?: NativeEvidenceIO) {
    this.io = io ?? createNativeEvidenceIO(storageRoot);
  }

  private removable(entry: NativeEvidenceEntry, roots: NativeEvidenceRoots, activeRoots: Set<string>) {
    const key = nativeEvidenceKey(entry);
    if (activeRoots.has(key)) return false;
    const retained = roots.references.get(key);
    if (!retained) return true;
    if (!entry.temporary) return false;
    // Keep potential recovery bytes if the referenced final version is missing/damaged.
    try {
      decodeEvidence(retained, this.io.read(retained));
      return true;
    } catch (error) {
      if (error instanceof NativeEvidenceUnavailable) return false;
      throw error;
    }
  }

  async prepare(scope: NativeEvidenceScope, kind: NativeEvidenceKind, payload: Uint8Array, signal?: AbortSignal) {
    // Encoding takes ownership before asynchronous work; later caller mutation cannot change the file.
    const encoded = encodeEvidence(nativeEvidenceScope(scope), kind, payload);
    const operation = this.operations.begin([nativeEvidenceKey(encoded.ref)], signal);
    return (async () => {
      try {
        await this.io.publish(encoded.ref, encoded.encoded, operation.signal);
        operation.assertActive();
        const bytes = decodeEvidence(encoded.ref, this.io.read(encoded.ref));
        operation.ready(() => {});
        return Object.freeze({
          ref: encoded.ref,
          read() {
            operation.assertActive();
            return bytes;
          },
          assertActive: operation.assertActive,
          release: operation.release,
        });
      } catch (error) {
        operation.finish();
        throw error;
      }
    })();
  }

  /** Preparation owns this root until explicit release after durability, including cancellation/close. */
  pinSync(scope: NativeEvidenceScope, input: NativeEvidenceRef, signal?: AbortSignal) {
    const ref = Object.freeze(structuredClone(input));
    if (ref.scope !== nativeEvidenceScope(scope))
      throw new NativeEvidenceUnavailable(new Error("Native evidence belongs to another authority/field"));
    assertEvidenceRef(ref);
    const operation = this.operations.begin([nativeEvidenceKey(ref)], signal);
    // Do not mark this pin as an auto-releasing returned byte lease. Its owning finally drains it.
    return Object.freeze({
      ref,
      read: () => {
        operation.assertActive();
        const bytes = decodeEvidence(ref, this.io.read(ref));
        operation.assertActive();
        return bytes;
      },
      assertActive: operation.assertActive,
      release() {
        operation.finish();
      },
    });
  }

  leaseSync(scope: NativeEvidenceScope, input: NativeEvidenceRef, signal?: AbortSignal) {
    const ref = Object.freeze(structuredClone(input));
    if (ref.scope !== nativeEvidenceScope(scope))
      throw new NativeEvidenceUnavailable(new Error("Native evidence belongs to another authority/field"));
    const operation = this.operations.begin([nativeEvidenceKey(ref)], signal);
    try {
      const bytes = decodeEvidence(ref, this.io.read(ref));
      operation.ready(() => {});
      return Object.freeze({
        ref,
        read() {
          operation.assertActive();
          return bytes;
        },
        assertActive: operation.assertActive,
        release: operation.release,
      });
    } catch (error) {
      operation.finish();
      throw error;
    }
  }

  /** Caller captures every owning Store, including closed/private/foreign-authority rows. */
  reconcile(scope: NativeEvidenceScope, capture: () => Promise<NativeEvidenceRoots>) {
    const id = nativeEvidenceScope(scope);
    return this.operations.reconcile(async (activeRoots, signal) => {
      const roots = await capture();
      signal.throwIfAborted();
      if (!roots.complete) return { complete: false, removed: 0 };
      let removed = 0;
      for (const entry of await this.io.entries(id)) {
        signal.throwIfAborted();
        if (!this.removable(entry, roots, activeRoots())) continue;
        await this.io.remove(entry);
        removed++;
      }
      return { complete: true, removed };
    });
  }

  close() {
    return this.operations.close();
  }
}
