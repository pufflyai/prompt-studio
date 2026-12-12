import { expect, test } from "bun:test";
import { setImmediate } from "node:timers/promises";
import { bucketOf, LocalOrderer, openStore, Replica } from "pstdio-records";
import { createSyncSpace, sealBlob, sealState } from "pstdio-sync/encryption";
import type { DocumentRelay } from "pstdio-sync/relay";
import type { StateInfo } from "pstdio-sync-contracts";
import { readAssetMetadata } from "./asset-metadata";
import type { RecordsAssetTransport, ScopedAssetDescriptor } from "./asset-types";
import { adoptLatestState, publishLatestState } from "./latest-state";
import { encode } from "./wire";

const schema = { "example.a/item": {} };
const asset = { sha256: "a".repeat(64), byteLength: 3, mediaType: "text/plain" };
const descriptor: ScopedAssetDescriptor = {
  ownerId: "example.a",
  asset,
  blobId: "asset_cipher_0123456789abcdef",
  encrypted: { sha256: "b".repeat(64), byteLength: 35, mediaType: "application/octet-stream" },
};
const unexpected = async () => {
  throw new Error("Unexpected state operation");
};

const fixture = async () => {
  const source = openStore({ path: ":memory:", schema });
  const store = openStore({ path: ":memory:", schema });
  const author = new Replica({ store: source, device: "author", schema });
  author.orderer = new LocalOrderer();
  author.online = true;
  const first = "first";
  let second = "second";
  while (
    bucketOf(first, 256) === bucketOf(second, 256) ||
    Math.floor(bucketOf(first, 256) / 16) !== Math.floor(bucketOf(second, 256) / 16)
  )
    second += "x";
  author.saveValue(first, "example.a/item", { file: { $asset: asset } });
  author.saveValue(second, "example.a/item", { file: { $asset: asset } });
  const space = await createSyncSpace({
    projectId: "project",
    spaceOwner: null,
    keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
  });
  const documentId = await space.documentId("records-v2");
  const bucket = bucketOf(first, 256);
  const page = await sealBlob(space, encode({ format: 2, records: author.pageRecords(bucket), assets: [descriptor] }));
  const pages = { [bucket]: page.blobId, [bucketOf(second, 256)]: "missing_page_0123456789abcdef" };
  const envelope = await sealState(space, documentId, {
    baseStateId: null,
    through: author.meta().appliedSeq,
    state: encode({
      format: 2,
      epoch: 1,
      upToSeq: author.meta().appliedSeq,
      upToPos: author.meta().appliedPos,
      devices: {},
      pages,
    }),
    summary: encode({}),
    blobIds: Object.values(pages),
  });
  const state: StateInfo = {
    ...envelope,
    byteLength: Buffer.from(envelope.payload, "base64").length,
    deviceId: "author",
    createdAt: new Date().toISOString(),
  };
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const failed = Promise.withResolvers<void>();
  const controller = new AbortController();
  const failure = new Error("ordinary page unavailable");
  let ingestSignal: AbortSignal | undefined;
  const assets: RecordsAssetTransport = {
    prepare: async () => [descriptor],
    ingest: async (_uses, _descriptors, signal) => {
      ingestSignal = signal;
      entered.resolve();
      // An admitted provider may need to finish I/O before it can observe cancellation.
      await released.promise;
    },
    missing: async () => {},
    ensureUploaded: async () => {},
    ensureLocal: async () => {},
    close: async () => {},
  };
  const blobs: NonNullable<DocumentRelay["blobs"]> = { put: unexpected, get: unexpected };
  const relay = {
    read: unexpected,
    update: unexpected,
    replace: unexpected,
    state: async () => Buffer.from(envelope.payload, "base64"),
    blobs,
  } satisfies DocumentRelay;
  const reader = new Replica({ store, device: "reader", schema });
  return {
    source,
    store,
    author,
    state,
    page,
    bucket,
    entered,
    released,
    failed,
    controller,
    failure,
    assets,
    relay,
    input: {
      replica: reader,
      space,
      documentId,
      relay,
      origin: "https://relay.fixture.test",
      signal: controller.signal,
      assets,
    },
    ingestSignal: () => ingestSignal,
    close() {
      source.close();
      store.close();
    },
  };
};

for (const held of ["provider", "fetch"] as const)
  test(`failed state adoption joins an admitted ${held} before returning`, async () => {
    const f = await fixture();
    f.relay.blobs.get = async (id) => {
      if (id === f.page.blobId) {
        if (held === "fetch") {
          f.entered.resolve();
          await f.released.promise;
        }
        return f.page.bytes;
      }
      await f.entered.promise;
      f.failed.resolve();
      throw f.failure;
    };
    let returned = false;
    const pending = adoptLatestState(f.input, f.state, false)
      .then(
        () => undefined,
        (error: unknown) => error,
      )
      .finally(() => {
        returned = true;
      });
    try {
      await f.failed.promise;
      const ownerEnded = new Error("state owner ended while draining");
      if (held === "fetch") f.controller.abort(ownerEnded);
      await setImmediate();
      expect(returned).toBe(false);
      if (held === "provider") expect(f.ingestSignal()?.aborted).toBe(true);
      f.released.resolve();
      expect(await pending).toBe(held === "fetch" ? ownerEnded : f.failure);
      expect(f.store.meta().appliedSeq).toBe(0);
      expect(readAssetMetadata(f.store, "page-assets", "", f.page.blobId)).toBeUndefined();
    } finally {
      f.controller.abort();
      f.released.resolve();
      await pending;
      await setImmediate();
      f.close();
    }
  });

test("failed state publication joins a provider before returning and cancels its pending upload", async () => {
  const f = await fixture();
  let preparations = 0;
  let uploads = 0;
  let signal: AbortSignal | undefined;
  f.assets.prepare = async (_uses, _mode, request) => {
    if (++preparations === 1) {
      signal = request;
      f.entered.resolve();
      await f.released.promise;
      return [descriptor];
    }
    await f.entered.promise;
    f.failed.resolve();
    throw f.failure;
  };
  f.relay.blobs.put = async () => {
    uploads++;
  };
  let returned = false;
  const pending = publishLatestState({ ...f.input, replica: f.author }, null)
    .then(
      () => undefined,
      (error: unknown) => error,
    )
    .finally(() => {
      returned = true;
    });
  try {
    await f.failed.promise;
    await setImmediate();
    expect(returned).toBe(false);
    expect(signal?.aborted).toBe(true);
    f.released.resolve();
    expect(await pending).toBe(f.failure);
    expect(uploads).toBe(0);
    expect(f.author.meta().manifest).toBeNull();
  } finally {
    f.controller.abort();
    f.released.resolve();
    await pending;
    await setImmediate();
    f.close();
  }
});
