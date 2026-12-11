import { type PageRecord, type Save, unflatten } from "pstdio-records";
import { assetReferenceSchema, assetSchema } from "pstdio-sync-contracts";
import { z } from "zod";
import { assetKey } from "./asset-metadata";
import type { AssetUse, ScopedAssetDescriptor } from "./asset-types";

export const scopedAssetDescriptorSchema = assetReferenceSchema.extend({
  ownerId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
});
export const assetUseKey = (use: AssetUse) => JSON.stringify([use.ownerId, assetKey(use.asset)]);
const kindOwner = (kind: string) => {
  const separator = kind.indexOf("/");
  const owner = separator > 0 ? kind.slice(0, separator) : "";
  return scopedAssetDescriptorSchema.shape.ownerId.parse(owner);
};
const usesIn = (input: { kind: string; value: unknown }[]) => {
  const uses = new Map<string, AssetUse>();
  for (const { kind, value } of input) {
    const pending = [value];
    while (pending.length) {
      const node = pending.pop();
      if (!node || typeof node !== "object") continue;
      if (!Array.isArray(node) && "$asset" in node) {
        const use = { ownerId: kindOwner(kind), asset: assetSchema.parse(node.$asset) };
        uses.set(assetUseKey(use), use);
      }
      pending.push(...Object.values(node));
    }
  }
  return [...uses.values()];
};
export const batchAssetUses = (saves: Save[]) =>
  usesIn(
    saves.flatMap((save) => save.changes.map((change) => ({ kind: change.kind, value: unflatten(change.set ?? {}) }))),
  );
export const pageAssetUses = (records: PageRecord[]) =>
  usesIn(records.map((row) => ({ kind: row.kind, value: row.val })));

/** Pure authenticated-payload check, before any provider I/O or canonical application. */
export const validateAssetDescriptors = (uses: AssetUse[], input: unknown): ScopedAssetDescriptor[] => {
  const expected = new Set(uses.map(assetUseKey));
  const found = new Map<string, ScopedAssetDescriptor>();
  const blobs = new Map<string, string>();
  for (const reference of z.array(scopedAssetDescriptorSchema).parse(input)) {
    const key = assetUseKey(reference);
    if (!expected.has(key)) throw new Error("Asset descriptor has no matching owner/asset use");
    const previous = found.get(key);
    if (previous && JSON.stringify(previous) !== JSON.stringify(reference))
      throw new Error("Conflicting asset descriptors");
    if (blobs.has(reference.blobId) && blobs.get(reference.blobId) !== key)
      throw new Error("Cipher blob is bound to another owner/asset use");
    found.set(key, reference);
    blobs.set(reference.blobId, key);
  }
  if (found.size !== expected.size) throw new Error("Missing asset descriptor");
  return [...found.values()];
};
