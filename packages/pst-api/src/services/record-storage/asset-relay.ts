import { assetReferenceSchema } from "pstdio-api-contracts";
import {
  type AssetUse,
  assetUseKey,
  type RecordsAssetReferences,
  type RecordsAssetTransport,
  type ScopedAssetDescriptor,
  validateAssetDescriptors,
} from "pstdio-records-sync";
import type { SyncSpace } from "pstdio-sync/encryption";
import { createDocumentRelay } from "pstdio-sync/relay";
import { assertOwner } from "../records/identity";
import { createAssetRelayTransfers } from "./asset-relay-transfer";
import type { RawRecordAssetStore } from "./raw-assets";

/** One binding/key/access lifetime. The owner resolves this dynamically, never from a captured public wrapper. */
export const createRecordsAssetTransport = (input: {
  space: SyncSpace;
  origin: string;
  access: () => Promise<{ token: string; expiresAt: string }>;
  references: RecordsAssetReferences;
  local: (ownerId: string, signal: AbortSignal) => RawRecordAssetStore;
  signal?: AbortSignal;
}): RecordsAssetTransport => {
  const controller = new AbortController();
  const active = new Set<Promise<unknown>>();
  const queues = new Map<string, Promise<void>>();
  let closed = false;
  let closing: Promise<void> | undefined;
  const documentId = input.space.documentId("records-v2");
  const transfers = createAssetRelayTransfers({
    ...input,
    relay: async (signal) => {
      const id = await documentId;
      signal.throwIfAborted();
      return createDocumentRelay({
        origin: input.origin,
        space: input.space,
        documentId: id,
        token: async () => (await input.access()).token,
        signal,
        protocolVersion: 2,
        documentFormat: 2,
      });
    },
  });
  const uses = (values: AssetUse[]) => {
    const found = new Map<string, AssetUse>();
    for (const value of values) {
      assertOwner(value.ownerId);
      const use = { ownerId: value.ownerId, asset: assetReferenceSchema.parse(value.asset) };
      found.set(assetUseKey(use), use);
    }
    return [...found.values()];
  };
  const run = <T>(request: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>) => {
    if (closed) return Promise.reject<T>(new Error("Records asset transport is closed"));
    const signals = [controller.signal, input.signal, request].filter((signal): signal is AbortSignal => !!signal);
    const signal = AbortSignal.any(signals);
    const result = Promise.resolve().then(() => {
      signal.throwIfAborted();
      return work(signal);
    });
    active.add(result);
    const forget = () => active.delete(result);
    void result.then(forget, forget);
    return result;
  };
  const serial = <T>(use: AssetUse, signal: AbortSignal, work: () => Promise<T>) => {
    const key = assetUseKey(use);
    const result = (queues.get(key) ?? Promise.resolve()).then(() => {
      signal.throwIfAborted();
      return work();
    });
    const tail = result.then(
      () => {},
      () => {},
    );
    queues.set(key, tail);
    void tail.then(() => {
      if (queues.get(key) === tail) queues.delete(key);
    });
    return result;
  };
  const prepare = (values: AssetUse[], mode: "reuse" | "resume" | "resend", request?: AbortSignal) => {
    const captured = uses(values);
    return run(request, async (signal) => {
      const references: ScopedAssetDescriptor[] = [];
      for (const use of captured)
        references.push(await serial(use, signal, () => transfers.prepare(use.ownerId, use.asset, mode, signal)));
      signal.throwIfAborted();
      return structuredClone(references);
    });
  };
  return {
    prepare,
    async ingest(values, inputReferences, request) {
      const captured = uses(values);
      const references = validateAssetDescriptors(captured, inputReferences);
      return run(request, async (signal) => {
        await input.references.remember(references);
        signal.throwIfAborted();
        for (const reference of references)
          await serial(reference, signal, () => transfers.download(reference, signal));
        signal.throwIfAborted();
        await input.references.hold(references);
      });
    },
    missing(blobIds) {
      const captured = [...new Set(blobIds)];
      return run(undefined, () => input.references.release(captured));
    },
    ensureUploaded(ownerId, assets, signal) {
      return prepare(
        assets.map((asset) => ({ ownerId, asset })),
        "resend",
        signal,
      ).then(() => {});
    },
    ensureLocal(ownerId, assets, request) {
      const captured = uses(assets.map((asset) => ({ ownerId, asset })));
      return run(request, async (signal) => {
        for (const use of captured) await serial(use, signal, () => transfers.local(use.ownerId, use.asset, signal));
      });
    },
    close() {
      if (closing) return closing;
      closed = true;
      controller.abort(new DOMException("Records asset binding closed", "AbortError"));
      closing = Promise.allSettled(active).then(() => {});
      return closing;
    },
  };
};
