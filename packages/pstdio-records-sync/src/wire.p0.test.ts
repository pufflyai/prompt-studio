import { expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import type { PageRecord, Save } from "pstdio-records";
import { InvalidRecordsPayloadError } from "./decoder/errors";
import { decodeOwnedCore } from "./decoder/stream";
import { decode, decodeBatch, decodePagePayload, decodeUpdatePayload, encode } from "./wire";

const asset = { sha256: "a".repeat(64), byteLength: 3, mediaType: "text/plain; name=🌈" };
const reference = {
  encrypted: { sha256: "b".repeat(64), byteLength: 36, mediaType: "application/octet-stream" },
  blobId: "ordinary_blob_0123456789",
  asset,
  ownerId: "example.a",
};
const saves: Save[] = [
  {
    id: "save",
    device: "author",
    at: 0,
    base: 0,
    changes: [{ id: "example.a:one", kind: "example.a/item", set: { "/file": { $asset: asset } } }],
  },
];
const batch = { assets: [reference], device: "author", counter: 1, saves };
const row: PageRecord = {
  id: "example.a:one",
  kind: "example.a/item",
  val: { file: { $asset: asset }, count: 1 },
  stamps: {},
  texts: { "/body": "ordinary historical text" },
  rev: 0,
  deleted: false,
};

test("the decoder budgets inflated UTF-8 bytes across slices and descriptor replay", async () => {
  const signal = new AbortController().signal;
  const records = [{ ...row, texts: { "/body": "ordinary historical text 🌈 ".repeat(600) } }];
  const page = { format: 2, records, assets: [reference] };
  for (const [kind, value] of [
    ["update", batch],
    ["page", page],
  ] as const) {
    const limit = Buffer.byteLength(JSON.stringify(value));
    expect(() => encode(value, limit - 1)).toThrow("decode budget");
    const bytes = encode(value, limit);
    await expect(decodeOwnedCore(bytes, kind, signal, limit - 1)).rejects.toThrow("decode budget");
    const frame = await decodeOwnedCore(bytes, kind, signal, limit);
    expect(await frame.assets([{ ownerId: reference.ownerId, asset }])).toEqual([reference]);
    if (kind === "page") expect(frame.value).toEqual({ format: 2, records });
  }
});

test("the frame writer and reader count the same bytes for native JSON string escapes", async () => {
  const rows = [{ ...row, val: { note: "line one\u0085line two\n🌈" } }];
  const limit = Buffer.byteLength(JSON.stringify(rows));
  const result = await decodeOwnedCore(encode(rows, limit), "page", new AbortController().signal, limit);
  expect(result.value).toEqual(rows);
});

test("summary and manifest decompression observes the local decode budget", () => {
  const summary = { format: 2, epoch: 0, upToSeq: 1, devices: { author: 1 } };
  for (const value of [summary, { ...summary, upToPos: 1, pages: { "1": reference.blobId } }]) {
    const limit = Buffer.byteLength(JSON.stringify(value));
    expect(() => encode(value, limit - 1)).toThrow("decode budget");
    const bytes = encode(value, limit);
    expect(() => decode(bytes, limit - 1)).toThrow("decode budget");
    expect(decode(bytes, limit)).toEqual(value);
  }
});

test("streamed batch and page metadata preserve field order independence and existing core values", async () => {
  expect((await decodeBatch(encode(batch), 1)).assets).toEqual([reference]);
  const text = JSON.stringify({ assets: [reference], records: [row], format: 2 }).replace(
    '"count":1',
    '"count":1e0,"count":2.5e0',
  );
  expect((await decodePagePayload(gzipSync(text))).records[0]?.val.count).toBe(2.5);
  const ownerId = `example.${"owner".repeat(100)}`;
  const publicAsset = { ...asset, mediaType: `application/x-${"🌈".repeat(600)}` };
  const page = await decodePagePayload(
    encode({
      format: 2,
      records: [{ ...row, kind: `${ownerId}/item`, val: { file: { $asset: publicAsset } } }],
      assets: [{ ...reference, ownerId, asset: publicAsset }],
    }),
  );
  expect(page.assets[0]?.asset.mediaType).toBe(publicAsset.mediaType);
  expect(page.assets[0]?.ownerId).toBe(ownerId);
});

test("streamed metadata requires exact unique uses and the fixed internal cipher shape", async () => {
  const two = { ...row, id: "example.a:two", val: { file: { $asset: { ...asset, sha256: "c".repeat(64) } } } };
  for (const value of [
    { ...batch, assets: [reference, reference] },
    { ...batch, assets: [{ ...reference, extra: true }] },
    { ...batch, assets: [{ ...reference, encrypted: { ...reference.encrypted, mediaType: "text/plain" } }] },
  ])
    await expect(decodeUpdatePayload(encode(value), 1)).rejects.toBeInstanceOf(InvalidRecordsPayloadError);
  await expect(
    decodePagePayload(encode({ format: 2, records: [row, two], assets: [reference, reference] })),
  ).rejects.toBeInstanceOf(InvalidRecordsPayloadError);
  const duplicate = JSON.stringify(batch).replace(
    '"ownerId":"example.a"',
    '"ownerId":"example.a","ownerId":"example.a"',
  );
  await expect(decodeBatch(gzipSync(duplicate), 1)).rejects.toBeInstanceOf(InvalidRecordsPayloadError);
});

test("asset-free batches, legacy pages and oversized pointers retain their distinct contracts", async () => {
  const plain = {
    ...batch,
    assets: undefined,
    saves: [{ ...saves[0]!, changes: [{ id: "plain", kind: "example.a/item", set: { "/title": "plain" } }] }],
  };
  expect((await decodeBatch(encode(plain), 1)).assets).toEqual([]);
  expect((await decodePagePayload(encode([{ ...row, val: {} }]))).assets).toEqual([]);
  await expect(decodePagePayload(encode({ format: 2, records: [] }))).rejects.toBeInstanceOf(
    InvalidRecordsPayloadError,
  );
  expect(await decodeUpdatePayload(encode({ blobId: reference.blobId }), 1)).toEqual({
    type: "blob",
    blobId: reference.blobId,
  });
  await expect(decodeBatch(encode({ blobId: reference.blobId }), 1)).rejects.toBeInstanceOf(InvalidRecordsPayloadError);
  await expect(decodeUpdatePayload(encode({ blobId: reference.blobId, assets: [] }), 1)).rejects.toBeInstanceOf(
    InvalidRecordsPayloadError,
  );
});

test("descriptor integer spellings remain exact while ordinary core numbers keep JSON semantics", async () => {
  for (const value of ["36", "36.0", "3.6e1", "0.0036e4"]) {
    const text = JSON.stringify(batch).replace('"byteLength":36', `"byteLength":${value}`);
    expect((await decodeBatch(gzipSync(text), 1)).assets[0]?.encrypted.byteLength).toBe(36);
  }
  await expect(
    decodeBatch(gzipSync(JSON.stringify(batch).replace('"byteLength":36', '"byteLength":35.5')), 1),
  ).rejects.toBeInstanceOf(InvalidRecordsPayloadError);
});

test("decoder cancellation remains an owned lifetime failure and yields to external callbacks", async () => {
  const reason = new Error("binding ended");
  await expect(decodeBatch(encode(batch), 1, AbortSignal.abort(reason))).rejects.toBe(reason);
  const rows = Array.from({ length: 60 }, (_, i) => ({
    ...row,
    id: `row-${i}`,
    val: { ...row.val, note: `note-${i} ${"ordinary text 🌈 ".repeat(12)}` },
  }));
  const controller = new AbortController();
  const result = decodePagePayload(encode({ format: 2, records: rows, assets: [reference] }), controller.signal);
  const timer = setImmediate(() => controller.abort(reason));
  try {
    await expect(result).rejects.toBe(reason);
  } finally {
    clearImmediate(timer);
  }
  expect((await decodePagePayload(encode({ format: 2, records: [row], assets: [reference] }))).records).toEqual([row]);
  await expect(decodeBatch(Buffer.from("ordinary invalid gzip"), 1)).rejects.toBeInstanceOf(InvalidRecordsPayloadError);
});
