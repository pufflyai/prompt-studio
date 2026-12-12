import { setImmediate } from "node:timers/promises";
import { type PageRecord, type Save, unflatten } from "pstdio-records";
import { assetReferenceSchema, assetSchema, maxBlobReferences } from "pstdio-sync-contracts";
import { z } from "zod";
import { assetKey } from "./asset-metadata";
import type { AssetUse, ScopedAssetDescriptor } from "./asset-types";
import { InvalidRecordsPayloadError, validatePayload } from "./decoder/errors";

export const cipherMediaType = "application/octet-stream";
export const scopedAssetDescriptorSchema = assetReferenceSchema.extend({
  ownerId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
  encrypted: assetSchema.extend({ mediaType: z.literal(cipherMediaType) }),
});
export const assetUseKey = (use: AssetUse) => JSON.stringify([use.ownerId, assetKey(use.asset)]);
const kindOwner = (kind: string) => {
  const separator = kind.indexOf("/");
  const owner = separator > 0 ? kind.slice(0, separator) : "";
  return scopedAssetDescriptorSchema.shape.ownerId.parse(owner);
};
function* candidates(input: Iterable<{ kind: string; value: unknown }>) {
  for (const { kind, value } of input) {
    const pending = [value];
    while (pending.length) {
      const node = pending.pop();
      yield undefined;
      if (!node || typeof node !== "object") continue;
      if (!Array.isArray(node) && "$asset" in node)
        yield { ownerId: kindOwner(kind), asset: assetSchema.parse(node.$asset) };
      for (const child of Object.values(node)) {
        pending.push(child);
        yield undefined;
      }
    }
  }
}
const usesIn = (input: Iterable<{ kind: string; value: unknown }>) => {
  const uses = new Map<string, AssetUse>();
  for (const use of candidates(input)) if (use) uses.set(assetUseKey(use), use);
  return [...uses.values()];
};
function* batchValues(saves: Save[]) {
  for (const save of saves)
    for (const change of save.changes) yield { kind: change.kind, value: unflatten(change.set ?? {}) };
}
function* pageValues(records: PageRecord[]) {
  for (const row of records) yield { kind: row.kind, value: row.val };
}
export const batchAssetUses = (saves: Save[]) => usesIn(batchValues(saves));
export const pageAssetUses = (records: PageRecord[]) => usesIn(pageValues(records));
const collectUses = async (input: Iterable<{ kind: string; value: unknown }>, signal: AbortSignal) => {
  const found = new Map<string, AssetUse>();
  let work = 0;
  const iterator = candidates(input);
  try {
    for (;;) {
      signal.throwIfAborted();
      const next = validatePayload(() => iterator.next());
      if (next.done) break;
      const use = next.value;
      if (use) {
        found.set(assetUseKey(use), use);
        if (found.size > maxBlobReferences)
          throw new InvalidRecordsPayloadError(new Error("Asset uses exceed the flat root limit"));
      }
      if (++work % 256 === 0) await setImmediate(undefined, { signal });
    }
  } finally {
    iterator.return();
  }
  signal.throwIfAborted();
  return [...found.values()];
};
export const collectBatchAssetUses = (saves: Save[], signal: AbortSignal) => collectUses(batchValues(saves), signal);
export const collectPageAssetUses = (records: PageRecord[], signal: AbortSignal) =>
  collectUses(pageValues(records), signal);

/** Pure authenticated-payload check, before any provider I/O or canonical application. */
export const validateAssetDescriptors = (uses: AssetUse[], input: unknown): ScopedAssetDescriptor[] => {
  const expected = new Set(uses.map(assetUseKey));
  if (!Array.isArray(input) || input.length !== expected.size || input.length > maxBlobReferences)
    throw new Error("Asset descriptor count must match unique required uses");
  const found = new Map<string, ScopedAssetDescriptor>();
  const blobs = new Map<string, string>();
  for (const raw of input) {
    const reference = scopedAssetDescriptorSchema.parse(raw);
    const key = assetUseKey(reference);
    if (!expected.has(key)) throw new Error("Asset descriptor has no matching owner/asset use");
    const previous = found.get(key);
    if (previous) throw new Error("Duplicate asset descriptor");
    if (blobs.has(reference.blobId) && blobs.get(reference.blobId) !== key)
      throw new Error("Cipher blob is bound to another owner/asset use");
    found.set(key, reference);
    blobs.set(reference.blobId, key);
  }
  if (found.size !== expected.size) throw new Error("Missing asset descriptor");
  return [...found.values()];
};
