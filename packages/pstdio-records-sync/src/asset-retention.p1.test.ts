import { expect, test } from "bun:test";
import { BUCKETS, LocalOrderer, openStore, Replica, type Save } from "pstdio-records";
import { assetMetadataEntry, internalAssetOwner } from "./asset-metadata";
import { createRecordsAssetReferences } from "./asset-references";
import { pruneRecordAssetMetadata } from "./asset-retention";
import type { ScopedAssetDescriptor } from "./asset-types";
import { nativeStateFixture } from "./native-state.fixture";

const asset = (key: string) => ({ sha256: key.repeat(64), byteLength: 3, mediaType: "text/plain" });
const reference = (key: string, version = key): ScopedAssetDescriptor => ({
  ownerId: "example.a",
  asset: asset(key),
  blobId: version.repeat(24),
  encrypted: { sha256: version.repeat(64), byteLength: 35, mediaType: "application/octet-stream" },
});

test("drained asset pruning preserves canonical pages, pending, staging and retained recovery drafts", async () => {
  const schema = { "example.a/item": {} };
  const store = openStore({ path: ":memory:", schema });
  const replica = new Replica({ store, device: "device", schema });
  const references = createRecordsAssetReferences(store);
  try {
    const old = reference("a", "1");
    const current = reference("a", "2");
    const retired = reference("a", "3");
    for (const value of [old, current, retired]) await references.remember([value]);
    await references.set(current, old.blobId);
    const other = ["b", "c", "d", "e", "f"].map((key) => reference(key));
    for (const value of other) await references.set(value, null);
    replica.orderer = new LocalOrderer();
    replica.saveValue("example.a:one", "example.a/item", { file: { $asset: asset("a") } });
    replica.saveValue("example.a:deleted", "example.a/item", { file: { $asset: asset("e") } });
    replica.save([{ id: "example.a:deleted", kind: "example.a/item", del: true }]);
    replica.orderer = null;
    replica.saveValue("example.a:one", "example.a/item", { file: { $asset: asset("b") } });
    const draft: Save = {
      id: "draft",
      device: "device",
      at: 0,
      base: 0,
      changes: [{ id: "example.a:draft", kind: "example.a/item", set: { "/file": { $asset: asset("d") } } }],
    };
    store.commit({
      meta: { pages: { "0": "current-page" } },
      outcomes: [{ save: draft.id, status: "unconfirmed", detail: { save: draft } }],
      stagedAdd: [
        { owner: "example.a", operation: "stage", expected: [asset("c").sha256], assets: [asset("c")] },
        assetMetadataEntry("", "current-page", {
          type: "page-assets",
          pageId: "current-page",
          bucket: 0,
          references: [old, other[3]!],
        }),
        assetMetadataEntry("", "old-page", {
          type: "page-assets",
          pageId: "old-page",
          bucket: 0,
          references: [retired],
        }),
      ],
    });
    await references.beginTransfer("example.a", "needed", other[0]!.encrypted, "cipher");
    await references.beginTransfer("example.a", "unused", other[4]!.encrypted, "cipher");
    await references.beginTransfer("example.a", "complete", asset("c"));
    await references.finishTransfer("example.a", "complete", asset("c"));
    const removed: string[] = [];
    const result = await pruneRecordAssetMetadata(store, async (input) => {
      expect(await references.get("example.a", asset("f"))).toBeDefined();
      removed.push(...input.assets.map((value) => value.sha256));
      expect(input.transfers.map((value) => value.operationId).sort()).toEqual(["complete", "unused"]);
    });
    expect(result.skipped).toBe(false);
    expect(removed.sort()).toEqual([retired.encrypted.sha256, other[4]!.encrypted.sha256].sort());
    expect(await references.versions("example.a", asset("a"))).toEqual([old, current]);
    for (const key of ["a", "b", "c", "d", "e"]) expect(await references.get("example.a", asset(key))).toBeDefined();
    expect(await references.get("example.a", asset("f"))).toBeUndefined();
    expect(await references.getTransfer("example.a", "needed", "cipher")).toBeDefined();
    expect(await references.getTransfer("example.a", "unused", "cipher")).toBeUndefined();
    expect(await references.getTransfer("example.a", "complete")).toBeUndefined();
    expect(store.staged(internalAssetOwner("page-assets", ""), "old-page")).toBeUndefined();
  } finally {
    store.close();
  }
});

test("refounding keeps the attachment of a retained native save while pruning unrelated assets", async () => {
  const kept = { ...reference("a"), ownerId: "example" };
  const unused = { ...reference("b"), ownerId: "example" };
  const source = await nativeStateFixture({
    projectId: "project",
    spaceKey: "shared",
    device: "device",
    changes: [{ id: "linked", kind: "example/item", set: { "/file": { $asset: kept.asset } } }],
  });
  const { replica, store } = source;
  try {
    const references = createRecordsAssetReferences(store);
    await references.set(kept, null);
    await references.set(unused, null);
    const { saves } = await source.assign();
    replica.online = false;
    replica.orderer = null;
    const buckets = Array.from({ length: BUCKETS }, (_, bucket) => bucket);
    await replica.adopt({
      buckets,
      records: buckets.flatMap((bucket) => replica.pageRecords(bucket)),
      upToSeq: 0,
      upToPos: 0,
      epoch: replica.meta().epoch + 1,
      manifest: "replacement",
      pages: {},
      devices: {},
      refound: true,
    });
    expect(store.get("linked")).toBeUndefined();
    expect(store.pending()).toEqual([]);
    expect(store.nativeRetainedPending(saves[0]!.id)?.save).toEqual(saves[0]);
    const removed: string[] = [];
    const result = await pruneRecordAssetMetadata(store, async ({ assets }) => {
      removed.push(...assets.map((item) => item.sha256));
    });
    expect(removed).toEqual([unused.encrypted.sha256]);
    expect(result.removedVersions).toBe(1);
    expect(await references.get(kept.ownerId, kept.asset)).toEqual(kept);
    expect(await references.get(unused.ownerId, unused.asset)).toBeUndefined();

    // Simulate an unavailable original. Its retained identity still prevents destructive pruning.
    store.idx.db.query("DELETE FROM pending WHERE id = ?").run(saves[0]!.id);
    const skipped = await pruneRecordAssetMetadata(store, async () => {
      throw new Error("Cannot prune without the retained body");
    });
    expect(skipped.skipped).toBe(true);
    expect(await references.get(kept.ownerId, kept.asset)).toEqual(kept);
  } finally {
    await source.close();
  }
});

test("failed cache deletion retains durable metadata and missing page provenance prevents pruning", async () => {
  const store = openStore({ path: ":memory:", schema: {} });
  const references = createRecordsAssetReferences(store);
  const unused = reference("f");
  try {
    await references.set(unused, null);
    await expect(
      pruneRecordAssetMetadata(store, async () => {
        throw new Error("disk failure");
      }),
    ).rejects.toThrow("disk failure");
    expect(await references.get(unused.ownerId, unused.asset)).toEqual(unused);
    store.commit({ meta: { pages: { "0": "unknown-page" } } });
    const result = await pruneRecordAssetMetadata(store, async () => {
      throw new Error("must not delete");
    });
    expect(result.skipped).toBe(true);
    expect(await references.get(unused.ownerId, unused.asset)).toEqual(unused);
  } finally {
    store.close();
  }
});

test("typed cache pruning traverses multiple primary-key pages without touching public stages", async () => {
  const store = openStore({ path: ":memory:", schema: {} });
  try {
    store.commit({
      stagedAdd: [
        { owner: "example.a", operation: "caller-owned", expected: ["unchanged"] },
        ...Array.from({ length: 205 }, (_, i) => {
          const operationId = `finished-${String(i).padStart(3, "0")}`;
          return assetMetadataEntry("example.a", operationId, {
            type: "cipher-transfer",
            ownerId: "example.a",
            operationId,
            expected: asset("a"),
            domain: "original",
            status: "complete",
          });
        }),
      ],
    });
    const result = await pruneRecordAssetMetadata(store, async ({ transfers, assets }) => {
      expect(transfers).toHaveLength(205);
      expect(assets).toEqual([]);
    });
    expect(result.removedTransfers).toBe(205);
    expect(store.assetMetadataPage("cipher-transfer")).toEqual([]);
    expect(store.staged("example.a", "caller-owned")?.expected).toEqual(["unchanged"]);
  } finally {
    store.close();
  }
});
