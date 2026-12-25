import { expect, test } from "bun:test";
import type { PageRecord, Save } from "pstdio-records";
import { batchAssetUses, validateAssetDescriptors } from "./asset-wire";
import { decodeBatch, decodePagePayload, encode } from "./wire";

const asset = { sha256: "a".repeat(64), byteLength: 3, mediaType: "text/plain" };
const reference = {
  ownerId: "example.a",
  asset,
  blobId: "a".repeat(22),
  encrypted: { ...asset, byteLength: 35, mediaType: "application/octet-stream" },
};
const saves: Save[] = [
  {
    id: "save",
    device: "author",
    at: 0,
    base: 0,
    changes: [{ id: "example.a:item", kind: "example.a/item", set: { "/file": { $asset: asset } } }],
  },
];
const batch = { device: "author", counter: 1, saves };

test("authenticated batch metadata names the exact owner and full public asset identity", async () => {
  expect((await decodeBatch(encode({ ...batch, assets: [reference] }), 1)).assets).toEqual([reference]);
  for (const assets of [
    [],
    [{ ...reference, ownerId: "example.b" }],
    [{ ...reference, asset: { ...asset, mediaType: "text/html" } }],
    [reference, { ...reference, blobId: "b".repeat(22) }],
  ])
    await expect(decodeBatch(encode({ ...batch, assets }), 1)).rejects.toThrow();
  expect(() => validateAssetDescriptors(batchAssetUses(saves), [reference, reference])).toThrow();
});

test("page descriptors are bound to exact canonical values, including retained tombstones", async () => {
  const row: PageRecord = {
    id: "example.a:item",
    kind: "example.a/item",
    val: { file: { $asset: asset } },
    stamps: {},
    rev: 0,
    deleted: true,
  };
  expect(await decodePagePayload(encode({ format: 2, records: [row], assets: [reference] }))).toEqual({
    records: [row],
    assets: [reference],
  });
  await expect(decodePagePayload(encode([row]))).rejects.toThrow("Missing asset descriptor");
  expect(await decodePagePayload(encode([{ ...row, val: {} }]))).toEqual({
    records: [{ ...row, val: {} }],
    assets: [],
  });
});
