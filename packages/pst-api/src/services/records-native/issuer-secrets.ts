import { randomBytes } from "node:crypto";
import { NativeOperations } from "pstdio-records";
import { type NativeIssuerBackend, type NativeIssuerBackendInput, openNativeIssuerBackend } from "./backend";
import { nativeIssuerRefSchema } from "./issuer-schema";
import { migrateNativeIssuer } from "./migration";
import {
  createNativeIssuerRef,
  encodeNativeIssuer,
  nativeIssuerIdentity,
  nativeSigner,
  readNativeIssuerKey,
} from "./signer";
import {
  type NativeIssuerAllocation,
  type NativeIssuerRef,
  type NativeIssuerScope,
  NativeIssuerUnavailable,
  type NativeSecretReferences,
  type NativeSignerLease,
} from "./types";

/** One native protected-purpose owner per app home. Nothing here opens or mutates a Records file. */
export class NativeIssuerSecrets {
  private readonly operations = new NativeOperations();
  private readonly ready: Promise<NativeIssuerBackend>;
  private migrations = Promise.resolve();

  constructor(input: NativeIssuerBackendInput) {
    const operation = this.operations.begin(["native-issuer-initialization"]);
    this.ready = openNativeIssuerBackend(input, operation).finally(operation.finish);
    void this.ready.catch(() => {});
  }

  private assertScope(backend: NativeIssuerBackend, scope: NativeIssuerScope, input: NativeIssuerRef) {
    const ref = nativeIssuerRefSchema.parse(input);
    const identity = nativeIssuerIdentity(backend.homeId, scope);
    if (
      ref.homeId !== backend.homeId ||
      ref.localAuthorityId !== identity.localAuthorityId ||
      ref.scopeId !== identity.scopeId
    )
      throw new NativeIssuerUnavailable("foreign");
    return ref;
  }

  async status() {
    const backend = await this.ready;
    return { mode: backend.mode, reason: backend.reason, homeId: backend.homeId };
  }

  private migrate(
    backend: NativeIssuerBackend,
    allocation: NativeIssuerAllocation,
    encoded: string,
    operation: ReturnType<NativeOperations["begin"]>,
  ) {
    // Only protected-key migration is serialized; generic Record planning never enters this queue.
    const pending = this.migrations
      .catch(() => {})
      .then(() => {
        operation.assertActive();
        return migrateNativeIssuer(backend, allocation, encoded, operation);
      });
    this.migrations = pending;
    return pending;
  }

  /** Caller must still prove absence/source identity in its final Store plan before publishing a ticket. */
  async prepareAbsent(scope: NativeIssuerScope, signal?: AbortSignal) {
    const secretRef = crypto.randomUUID();
    const operation = this.operations.begin([secretRef], signal);
    let key: Buffer | undefined;
    let transferred = false;
    try {
      const backend = await this.ready;
      operation.assertActive();
      const identity = nativeIssuerIdentity(backend.homeId, scope);
      for (const entry of backend.inventory.entries.values())
        if (entry.ref.scopeId === identity.scopeId && entry.phase === "published")
          throw new NativeIssuerUnavailable("provisioning", new Error("An issuer already exists in this namespace"));
      key = randomBytes(32);
      const ref = createNativeIssuerRef(backend.homeId, scope, secretRef, key);
      const allocation: NativeIssuerAllocation = { ref, mode: backend.mode, phase: "prepared" };
      backend.inventory.entries.set(secretRef, allocation);
      await backend.inventory.save(operation.signal);
      operation.assertActive();
      const encoded = encodeNativeIssuer(ref, key);
      const store = backend.backend(allocation.mode);
      await store.set(encoded, secretRef);
      operation.assertActive();
      const verified = readNativeIssuerKey(ref, await store.get(secretRef));
      verified.fill(0);
      operation.assertActive();
      const lease = nativeSigner(ref, key, operation);
      transferred = true;
      return lease;
    } finally {
      if (!transferred) {
        key?.fill(0);
        operation.finish();
      }
    }
  }

  async prepareExisting(scope: NativeIssuerScope, input: NativeIssuerRef, signal?: AbortSignal) {
    const operation = this.operations.begin([input.secretRef], signal);
    let key: Buffer | undefined;
    let transferred = false;
    try {
      const backend = await this.ready;
      operation.assertActive();
      const ref = this.assertScope(backend, scope, input);
      const allocation = backend.inventory.entries.get(ref.secretRef);
      if (!allocation || JSON.stringify(allocation.ref) !== JSON.stringify(ref))
        throw new NativeIssuerUnavailable("missing");
      if (allocation.mode === "keychain" && backend.mode !== "keychain")
        throw new NativeIssuerUnavailable("inaccessible");
      let encoded: string | null;
      try {
        encoded = await backend.backend(allocation.mode).get(ref.secretRef);
      } catch (error) {
        throw new NativeIssuerUnavailable("inaccessible", error);
      }
      operation.assertActive();
      key = readNativeIssuerKey(ref, encoded);
      await this.migrate(backend, allocation, encoded!, operation);
      operation.assertActive();
      const lease = nativeSigner(ref, key, operation);
      transferred = true;
      return lease;
    } finally {
      if (!transferred) {
        key?.fill(0);
        operation.finish();
      }
    }
  }

  /** Post-Store.durable bookkeeping only; this method itself cannot acknowledge native content. */
  async markPublished(lease: NativeSignerLease) {
    lease.assertActive();
    const operation = this.operations.begin([lease.ref.secretRef]);
    try {
      const backend = await this.ready;
      operation.assertActive();
      const allocation = backend.inventory.entries.get(lease.ref.secretRef);
      if (!allocation || JSON.stringify(allocation.ref) !== JSON.stringify(lease.ref))
        throw new NativeIssuerUnavailable("missing");
      lease.assertActive();
      allocation.phase = "published";
      await backend.inventory.save(operation.signal);
      operation.assertActive();
    } finally {
      operation.finish();
    }
  }

  /** Complete-home capture is mandatory. A missing referenced key is not an orphan. */
  reconcile(capture: () => Promise<NativeSecretReferences>) {
    return this.operations.reconcile(async (activeRoots, signal) => {
      const backend = await this.ready;
      const references = await capture();
      signal.throwIfAborted();
      if (!references.complete) return { complete: false, removed: 0 };
      let removed = 0;
      for (const [ref, entry] of backend.inventory.entries) {
        signal.throwIfAborted();
        if (entry.ref.homeId !== backend.homeId || references.refs.has(ref) || activeRoots().has(ref)) continue;
        if (entry.mode === "keychain" || backend.metadata.state.refs[ref]) {
          // Keep the journal until the protected backend can retire the entire generation.
          if (backend.mode !== "keychain") continue;
          await backend.keychain.delete(ref);
        }
        signal.throwIfAborted();
        await backend.file.delete(ref);
        backend.inventory.entries.delete(ref);
        await backend.inventory.save(signal);
        removed++;
      }
      return { complete: true, removed };
    });
  }

  close() {
    return this.operations.close();
  }
}
