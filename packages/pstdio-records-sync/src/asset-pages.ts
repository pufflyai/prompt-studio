import type { Store } from "pstdio-records";
import { openBlob } from "pstdio-sync/encryption";
import { stateEnvelopeSchema } from "pstdio-sync-contracts";
import { assetMetadataEntry, internalAssetOwner, readAssetMetadata } from "./asset-metadata";
import type { ScopedAssetDescriptor } from "./asset-types";
import {
  collectPageAssetUses,
  pageAssetUses,
  scopedAssetDescriptorSchema,
  validateAssetDescriptors,
} from "./asset-wire";
import type { StateInput } from "./latest-state";
import { withObjectSlot } from "./object-requests";
import { decodePagePayload } from "./wire";

export const flatBlobIds = (ids: Iterable<string>) => stateEnvelopeSchema.shape.blobIds.parse([...new Set(ids)]);
export const rememberPageAssets = async (
  store: Store,
  pageId: string,
  bucket: number,
  references: ScopedAssetDescriptor[],
) => {
  store.commit({ stagedAdd: [assetMetadataEntry("", pageId, { type: "page-assets", pageId, bucket, references })] });
  await store.durable();
};
const knownPageAssets = (store: Store, pageId: string, bucket: number) => {
  const entry = readAssetMetadata(store, "page-assets", "", pageId);
  if (!entry) return undefined;
  if (entry.type !== "page-assets" || entry.pageId !== pageId || entry.bucket !== bucket)
    throw new Error("Invalid canonical page asset association");
  return scopedAssetDescriptorSchema.array().parse(entry.references);
};
export const downloadPage = async (input: StateInput, bucket: number, pageId: string) => {
  const encrypted = await withObjectSlot(input.origin, input.signal, () => input.relay.blobs!.get(pageId));
  input.signal.throwIfAborted();
  const page = await decodePagePayload(await openBlob(input.space, pageId, encrypted), input.signal);
  input.signal.throwIfAborted();
  if (page.assets.length) {
    if (!input.assets) throw new Error("Records asset transport is unavailable");
    const uses = await collectPageAssetUses(page.records, input.signal);
    await input.assets.ingest(uses, page.assets, input.signal);
  }
  input.signal.throwIfAborted();
  await rememberPageAssets(input.replica.store, pageId, bucket, page.assets);
  input.signal.throwIfAborted();
  return page;
};
export const preparePageAssets = async (input: StateInput, records: Parameters<typeof pageAssetUses>[0]) => {
  const uses = pageAssetUses(records);
  if (!uses.length) return [];
  if (!input.assets) throw new Error("Records asset transport is unavailable");
  return validateAssetDescriptors(uses, await input.assets.prepare(uses, "resume", input.signal));
};
export const allPageRoots = async (input: StateInput, pages: Record<string, string>) => {
  const ids = new Set(Object.values(pages));
  for (const [bucket, pageId] of Object.entries(pages)) {
    const known = knownPageAssets(input.replica.store, pageId, Number(bucket));
    const references = known ?? (await downloadPage(input, Number(bucket), pageId)).assets;
    for (const reference of references) ids.add(reference.blobId);
  }
  return flatBlobIds(ids);
};
export const invalidateMissingPages = async (input: StateInput, pages: Record<string, string>, missing: string[]) => {
  const ids = new Set(missing);
  const dirty = new Set(input.replica.meta().dirty);
  for (const [bucket, pageId] of Object.entries(pages)) {
    const references = knownPageAssets(input.replica.store, pageId, Number(bucket));
    if (ids.has(pageId) || references?.some((reference) => ids.has(reference.blobId))) dirty.add(Number(bucket));
  }
  input.replica.store.commit({ meta: { dirty: [...dirty] } });
  await input.replica.store.durable();
  await input.assets?.missing(missing);
};
export const retirePageAssets = async (
  store: Store,
  previous: Record<string, string>,
  next: Record<string, string>,
) => {
  const retained = new Set(Object.values(next));
  const obsolete = [...new Set(Object.values(previous))].filter((id) => !retained.has(id));
  if (!obsolete.length) return;
  store.commit({
    stagedRemove: obsolete.map((operation) => ({ owner: internalAssetOwner("page-assets", ""), operation })),
  });
  await store.durable();
};
