import { expect, test } from "bun:test";
import { bucketOf, LocalOrderer, openStore, Replica } from "pstdio-records";
import { createSyncSpace, sealState } from "pstdio-sync/encryption";
import { DocumentBlobsMissing, type DocumentRelay } from "pstdio-sync/relay";
import type { StateEnvelope, StateInfo } from "pstdio-sync-contracts";
import { flatBlobIds } from "./asset-pages";
import { createRecordsAssetReferences } from "./asset-references";
import type { RecordsAssetTransport, ScopedAssetDescriptor } from "./asset-types";
import { adoptLatestState, publishLatestState } from "./latest-state";
import { encode } from "./wire";

const asset = (sha256: string) => ({ sha256: sha256.repeat(64), byteLength: 3, mediaType: "text/plain" });
/** State/metadata unit boundary; actual relay byte verification is covered by the provider integration. */
const metadataTransport = (store: ReturnType<typeof openStore>) => {
  const references = createRecordsAssetReferences(store);
  let next = 0;
  const transport: RecordsAssetTransport = {
    async prepare(uses) {
      const result: ScopedAssetDescriptor[] = [];
      for (const use of uses) {
        let reference = await references.get(use.ownerId, use.asset);
        if (!reference) {
          reference = {
            ...use,
            blobId: `cipher_blob_${String(++next).padStart(16, "0")}`,
            encrypted: { ...use.asset, byteLength: 35, mediaType: "application/octet-stream" },
          };
          await references.set(reference, null);
        }
        result.push(reference);
      }
      return result;
    },
    ingest: async (_uses, descriptors) => references.remember(descriptors),
    missing: (ids) => references.release(ids),
    ensureLocal: async () => {},
    ensureUploaded: async () => {},
    close: async () => {},
  };
  return { transport, references };
};

test("flat state roots retain canonical assets behind unchanged pages rather than pending replacements", async () => {
  const schema = { "example.a/item": {} };
  const store = openStore({ path: ":memory:", schema });
  const destination = openStore({ path: ":memory:", schema });
  const replica = new Replica({ store, device: "source", schema });
  replica.orderer = new LocalOrderer();
  replica.online = true;
  const id = "example.a:item";
  let other = "example.a:other";
  while (bucketOf(other, 256) === bucketOf(id, 256)) other += "x";
  const space = await createSyncSpace({
    projectId: "project",
    spaceOwner: null,
    keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
  });
  const documentId = await space.documentId("records-v2");
  const blobs = new Map<string, Uint8Array>();
  let latest: StateEnvelope | undefined;
  let missing: string | undefined;
  const relay = {
    read: async () => {
      throw new Error("unexpected read");
    },
    update: async () => {
      throw new Error("unexpected update");
    },
    replace: async (state: StateEnvelope) => {
      if (missing) {
        const id = missing;
        missing = undefined;
        throw new DocumentBlobsMissing([id]);
      }
      latest = state;
      return true;
    },
    state: async () => Buffer.from(latest!.payload, "base64"),
    blobs: {
      put: async (id: string, value: Uint8Array) => {
        blobs.set(id, value);
      },
      get: async (id: string) => {
        const value = blobs.get(id);
        if (!value) throw new Error("missing page");
        return value;
      },
    },
  } satisfies DocumentRelay;
  const source = metadataTransport(store);
  const input = {
    replica,
    space,
    documentId,
    relay,
    origin: "https://relay.fixture.test",
    signal: new AbortController().signal,
    assets: source.transport,
  };
  try {
    replica.saveValue(id, "example.a/item", { file: { $asset: asset("a") } });
    expect(await publishLatestState(input, null)).toBe(true);
    const firstPage = replica.meta().pages[String(bucketOf(id, 256))]!;
    const old = (await source.references.get("example.a", asset("a")))!;
    replica.orderer = null;
    replica.online = false;
    replica.saveValue(id, "example.a/item", { file: { $asset: asset("b") } });
    const applyOther = (seq: number) =>
      replica.applyBatches([
        {
          seq,
          device: "other",
          counter: seq,
          saves: [
            {
              id: `other-${seq}`,
              device: "other",
              at: 0,
              base: replica.meta().appliedPos,
              changes: [{ id: other, kind: "example.a/item", set: { "/title": String(seq) } }],
            },
          ],
        },
      ]);
    applyOther(2);
    expect(await publishLatestState(input, latest!.stateId)).toBe(true);
    expect(replica.meta().pages[String(bucketOf(id, 256))]).toBe(firstPage);
    expect(latest!.blobIds).toContain(old.blobId);
    expect(await source.references.get("example.a", asset("b"))).toBeUndefined();
    const reader = new Replica({ store: destination, device: "reader", schema });
    const received = metadataTransport(destination);
    const info: StateInfo = {
      ...latest!,
      byteLength: Buffer.from(latest!.payload, "base64").length,
      deviceId: "source",
      createdAt: new Date().toISOString(),
    };
    await adoptLatestState({ ...input, replica: reader, assets: received.transport }, info, false);
    expect(reader.store.get(id)?.val).toEqual({ file: { $asset: asset("a") } });
    expect(await received.references.get("example.a", asset("a"))).toEqual(old);
    applyOther(3);
    const previous = replica.meta().manifest;
    missing = old.blobId;
    await expect(publishLatestState(input, previous)).rejects.toBeInstanceOf(DocumentBlobsMissing);
    expect(replica.meta().manifest).toBe(previous);
    expect(replica.meta().dirty).toContain(bucketOf(id, 256));
    expect(replica.pendingCount()).toBe(1);
    expect(await publishLatestState(input, previous)).toBe(true);
    expect(replica.meta().pages[String(bucketOf(id, 256))]).not.toBe(firstPage);
    expect(latest!.blobIds).not.toContain(old.blobId);
    expect(replica.store.get(id)?.val).toEqual({ file: { $asset: asset("b") } });
  } finally {
    destination.close();
    store.close();
  }
});

test("the flat root union keeps the existing capacity including page and body roots", () => {
  const ids = Array.from({ length: 100000 }, (_, i) => `opaque_blob_${String(i).padStart(16, "0")}`);
  expect(flatBlobIds([...ids, ids[0]!])).toHaveLength(100000);
  expect(() => flatBlobIds([...ids, "another_page_blob_123456789"])).toThrow();
});

test("state adoption refuses a completed read whose owner ended on the page-free fast path", async () => {
  const store = openStore({ path: ":memory:", schema: {} });
  const replica = new Replica({ store, device: "reader", schema: {} });
  const space = await createSyncSpace({
    projectId: "project",
    spaceOwner: null,
    keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
  });
  const documentId = await space.documentId("records-v2");
  const manifest = { format: 2, epoch: 1, upToSeq: 1, upToPos: 4096, devices: {}, pages: {} };
  const envelope = await sealState(space, documentId, {
    baseStateId: null,
    through: 1,
    state: encode(manifest),
    summary: encode({}),
    blobIds: [],
  });
  const state: StateInfo = {
    ...envelope,
    byteLength: Buffer.from(envelope.payload, "base64").length,
    deviceId: "author",
    createdAt: new Date().toISOString(),
  };
  const unexpected = async () => {
    throw new Error("Unexpected state operation");
  };
  const reason = new Error("state owner ended");
  const controller = new AbortController();
  let reads = 0;
  const relay = {
    read: unexpected,
    update: unexpected,
    replace: unexpected,
    state: async () => {
      reads++;
      controller.abort(reason);
      return Buffer.from(envelope.payload, "base64");
    },
  } satisfies DocumentRelay;
  try {
    await expect(
      adoptLatestState(
        { replica, space, documentId, relay, origin: "https://relay.fixture.test", signal: controller.signal },
        state,
        false,
      ),
    ).rejects.toBe(reason);
    expect(store.meta().appliedSeq).toBe(0);
    expect(reads).toBe(1);
  } finally {
    store.close();
  }
});
