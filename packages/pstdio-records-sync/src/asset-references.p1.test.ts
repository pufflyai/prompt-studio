import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "pstdio-records";
import { createRecordsAssetReferences } from "./asset-references";
import type { ScopedAssetDescriptor } from "./asset-types";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots.length = 0;
});
const asset = { sha256: "a".repeat(64), byteLength: 3, mediaType: "text/plain" };
const descriptor = (ownerId: string, blobId: string, mediaType = asset.mediaType): ScopedAssetDescriptor => ({
  ownerId,
  asset: { ...asset, mediaType },
  blobId,
  encrypted: { sha256: "b".repeat(64), byteLength: 35, mediaType: "application/octet-stream" },
});
const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "records-asset-map-"));
  roots.push(root);
  const path = join(root, "project.db");
  return { path, open: () => openStore({ path, schema: {} }) };
};

test("owner and complete asset identities retain exact cipher mappings after restart", async () => {
  const f = fixture();
  let store = f.open();
  try {
    const refs = createRecordsAssetReferences(store);
    const a = descriptor("example.a", "a".repeat(22));
    const b = descriptor("example.b", "b".repeat(22));
    const html = descriptor("example.a", "c".repeat(22), "text/html");
    expect(await refs.set(a, null)).toBe(true);
    expect(await refs.set(b, null)).toBe(true);
    expect(await refs.set(html, null)).toBe(true);
    store.commit({
      stagedAdd: [
        {
          owner: "example.a",
          operation: JSON.stringify(["records-internal", "asset-reference"]),
          expected: ["public"],
        },
      ],
    });
    await store.durable();
    store.close();
    store = f.open();
    const reopened = createRecordsAssetReferences(store);
    expect(await reopened.get(a.ownerId, a.asset)).toEqual(a);
    expect(await reopened.get(b.ownerId, b.asset)).toEqual(b);
    expect(await reopened.get(html.ownerId, html.asset)).toEqual(html);
    expect(store.staged("example.a", JSON.stringify(["records-internal", "asset-reference"]))?.expected).toEqual([
      "public",
    ]);
  } finally {
    store.close();
  }
});

test("late confirmations and missing old versions cannot replace a current mapping", async () => {
  const store = fixture().open();
  try {
    const refs = createRecordsAssetReferences(store);
    const old = descriptor("example.a", "a".repeat(22));
    const next = descriptor("example.a", "b".repeat(22));
    expect(await refs.set(old, null)).toBe(true);
    expect(await refs.set(next, null)).toBe(false);
    expect(await refs.set(next, old.blobId)).toBe(true);
    await refs.hold([old]);
    expect([...(await refs.held([next]))]).toEqual([]);
    await refs.release([old.blobId]);
    expect(await refs.get(next.ownerId, next.asset)).toEqual(next);
    await refs.remember([old]);
    expect(await refs.get(next.ownerId, next.asset)).toEqual(next);
    await refs.hold([next]);
    expect([...(await refs.held([next]))]).toEqual([next.blobId]);
    await refs.release([next.blobId]);
    expect(await refs.get(next.ownerId, next.asset)).toBeUndefined();
    await refs.hold([next]);
    expect(await refs.get(next.ownerId, next.asset)).toBeUndefined();
    expect(await refs.versions(next.ownerId, next.asset)).toEqual([old, next]);
  } finally {
    store.close();
  }
});

test("internal transfer identity is durable and cannot be changed by a public operation", async () => {
  const f = fixture();
  let store = f.open();
  try {
    let refs = createRecordsAssetReferences(store);
    const staged = await refs.beginTransfer("example.a", "same-id", asset);
    expect(staged.status).toBe("staging");
    store.commit({ stagedAdd: [{ owner: "example.a", operation: "same-id", expected: ["unrelated"] }] });
    await store.durable();
    store.close();
    store = f.open();
    refs = createRecordsAssetReferences(store);
    expect(await refs.getTransfer("example.a", "same-id")).toEqual(staged);
    await expect(refs.beginTransfer("example.a", "same-id", { ...asset, mediaType: "text/html" })).rejects.toThrow(
      "identity",
    );
    await refs.finishTransfer("example.a", "same-id", asset);
    expect((await refs.getTransfer("example.a", "same-id"))?.status).toBe("complete");
    expect(store.staged("example.a", "same-id")?.expected).toEqual(["unrelated"]);
  } finally {
    store.close();
  }
});
