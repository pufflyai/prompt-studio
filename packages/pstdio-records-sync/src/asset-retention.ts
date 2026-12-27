import { assetSchema } from "pst-sync-contracts";
import type { InternalAssetMetadata, StagedEntry, Store } from "pstdio-records";
import { assetKey, assetMetadataEntry, internalAssetOwner, readAssetMetadata } from "./asset-metadata";
import type { RecordAssetCacheCleanup, ScopedAssetDescriptor } from "./asset-types";
import { assetUseKey, batchAssetUses, pageAssetUses, scopedAssetDescriptorSchema } from "./asset-wire";

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
function* inventory<T extends { owner: string; operation: string }>(read: (after?: [string, string]) => T[]) {
  let after: [string, string] | undefined;
  while (true) {
    const page = read(after);
    if (!page.length) return;
    yield* page;
    after = [page.at(-1)!.owner, page.at(-1)!.operation];
  }
}
const metadata = (store: Store, type: InternalAssetMetadata["type"]) =>
  inventory((after) => store.assetMetadataPage(type, after));
const retainedAssets = (store: Store) => {
  const keys = new Set<string>();
  const add = (uses: Parameters<typeof assetUseKey>[0][]) => {
    for (const use of uses) keys.add(assetUseKey(use));
  };
  for (const row of store.scanAll()) {
    add(pageAssetUses([row]));
    if (row.canon) add(pageAssetUses([{ ...row, val: row.canon }]));
  }
  add(batchAssetUses(store.pending().map((entry) => entry.save)));
  // A stream replacement removes native saves from the send queue but keeps their original atomic edits.
  for (const { value } of inventory((after) => store.nativeMetadataInventoryPage("native-carrier", after))) {
    if (value.type !== "native-carrier" || value.phase !== "retained") continue;
    const original = store.nativeRetainedPending(value.id);
    // A file-only recovery body cannot prove which attachments are safe to delete here.
    if (!original) return undefined;
    add(batchAssetUses([original.save]));
  }
  for (const draft of store.retainedAssetDrafts()) add(batchAssetUses([draft]));
  for (const stage of store.retainedAssetStages())
    add(stage.assets.map((asset) => ({ ownerId: stage.ownerId, asset: assetSchema.parse(asset) })));
  return keys;
};
interface RetentionPlan {
  retained: Set<string>;
  pages: Set<string>;
  pageBlobs: Set<string>;
  keptCipher: Set<string>;
  keptBlobs: Set<string>;
  updates: StagedEntry[];
  removals: Map<string, { owner: string; operation: string }>;
  cleanup: Map<string, RecordAssetCacheCleanup>;
  removedVersions: number;
  removedTransfers: number;
}
const retentionPlan = (store: Store) => {
  const retained = retainedAssets(store);
  if (!retained) return undefined;
  const plan: RetentionPlan = {
    retained,
    pages: new Set(Object.values(store.meta().pages)),
    pageBlobs: new Set(),
    keptCipher: new Set(),
    keptBlobs: new Set(),
    updates: [],
    removals: new Map(),
    cleanup: new Map(),
    removedVersions: 0,
    removedTransfers: 0,
  };
  for (const pageId of plan.pages) {
    const page = readAssetMetadata(store, "page-assets", "", pageId);
    // Unknown old provenance is conservative: never guess which historical descriptor is safe to remove.
    if (!page) return undefined;
    if (page.type !== "page-assets" || page.pageId !== pageId) throw new Error("Invalid asset page metadata");
    for (const reference of scopedAssetDescriptorSchema.array().parse(page.references)) {
      plan.retained.add(assetUseKey(reference));
      plan.pageBlobs.add(reference.blobId);
    }
  }
  return plan;
};
const discard = (plan: RetentionPlan, owner: string, operation: string) =>
  plan.removals.set(JSON.stringify([owner, operation]), { owner, operation });
const ownerCleanup = (plan: RetentionPlan, ownerId: string) => {
  scopedAssetDescriptorSchema.shape.ownerId.parse(ownerId);
  let value = plan.cleanup.get(ownerId);
  if (!value) {
    value = { ownerId, assets: [], transfers: [] };
    plan.cleanup.set(ownerId, value);
  }
  return value;
};
const planMappings = (store: Store, plan: RetentionPlan) => {
  for (const entry of metadata(store, "asset-reference")) {
    const value = entry.internal;
    if (value.type !== "asset-reference") throw new Error("Invalid asset mapping");
    if (entry.owner !== internalAssetOwner(value.type, value.ownerId) || entry.operation !== assetKey(value.asset))
      throw new Error("Invalid asset mapping identity");
    const needed = plan.retained.has(assetUseKey(value));
    const versions = value.versions.filter((version) => {
      const reference = scopedAssetDescriptorSchema.parse(version.reference);
      if (reference.ownerId !== value.ownerId || !same(reference.asset, value.asset))
        throw new Error("Invalid asset version identity");
      if (plan.pageBlobs.has(reference.blobId) || (needed && (!value.current || reference.blobId === value.current))) {
        plan.keptCipher.add(assetUseKey({ ownerId: value.ownerId, asset: reference.encrypted }));
        plan.keptBlobs.add(reference.blobId);
        return true;
      }
      ownerCleanup(plan, value.ownerId).assets.push(reference.encrypted);
      plan.removedVersions++;
      return false;
    });
    if (!versions.length && !needed) discard(plan, entry.owner, entry.operation);
    else if (versions.length !== value.versions.length)
      plan.updates.push(assetMetadataEntry(value.ownerId, entry.operation, { ...value, versions }));
  }
  for (const entry of metadata(store, "asset-blob"))
    if (!plan.keptBlobs.has(entry.operation)) discard(plan, entry.owner, entry.operation);
  for (const entry of metadata(store, "page-assets"))
    if (!plan.pages.has(entry.operation)) discard(plan, entry.owner, entry.operation);
};
const planTransfers = (store: Store, plan: RetentionPlan) => {
  for (const entry of metadata(store, "cipher-transfer")) {
    const value = entry.internal;
    if (value.type !== "cipher-transfer") throw new Error("Invalid asset transfer");
    if (entry.owner !== internalAssetOwner(value.type, value.ownerId) || entry.operation !== value.operationId)
      throw new Error("Invalid asset transfer identity");
    const domain = value.domain ?? "original";
    const asset = assetSchema.parse(value.expected);
    const key = assetUseKey({ ownerId: value.ownerId, asset });
    if (value.status === "staging" && (domain === "cipher" ? plan.keptCipher : plan.retained).has(key)) continue;
    const target = ownerCleanup(plan, value.ownerId);
    target.transfers.push({ operationId: value.operationId, domain });
    if (domain === "cipher") target.assets.push(asset);
    discard(plan, entry.owner, entry.operation);
    plan.removedTransfers++;
  }
};
const deleteCaches = async (plan: RetentionPlan, remove: (input: RecordAssetCacheCleanup) => Promise<void>) => {
  // Files first: a crash or deletion error leaves the durable candidates available to retry.
  for (const value of plan.cleanup.values()) {
    const assets = new Map<string, ScopedAssetDescriptor["encrypted"]>();
    for (const asset of value.assets)
      if (!plan.keptCipher.has(assetUseKey({ ownerId: value.ownerId, asset }))) assets.set(assetKey(asset), asset);
    await remove({ ...value, assets: [...assets.values()] });
  }
};

/** Caller has drained all writers, providers and byte streams for this file. No public admission runs here. */
export const pruneRecordAssetMetadata = async (
  store: Store,
  remove: (input: RecordAssetCacheCleanup) => Promise<void>,
) => {
  await store.durable();
  const plan = retentionPlan(store);
  if (!plan) return { skipped: true, removedVersions: 0, removedTransfers: 0 };
  planMappings(store, plan);
  planTransfers(store, plan);
  await deleteCaches(plan, remove);
  const deleted = [...plan.removals.values()];
  for (let index = 0; index < Math.max(deleted.length, plan.updates.length); index += 200) {
    store.commit({
      stagedAdd: plan.updates.slice(index, index + 200),
      stagedRemove: deleted.slice(index, index + 200),
    });
    await store.durable();
  }
  return { skipped: false, removedVersions: plan.removedVersions, removedTransfers: plan.removedTransfers };
};
