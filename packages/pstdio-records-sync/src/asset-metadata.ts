import type { InternalAssetMetadata, StagedEntry, Store } from "pstdio-records";
import { type Asset, assetSchema } from "pstdio-sync-contracts";

export const assetKey = (asset: Asset) => {
  const value = assetSchema.parse(asset);
  return JSON.stringify([value.sha256, value.byteLength, value.mediaType]);
};
export const internalAssetOwner = (type: InternalAssetMetadata["type"], ownerId: string) =>
  JSON.stringify(["records-internal", type, ownerId]);
export const readAssetMetadata = (store: Store, type: InternalAssetMetadata["type"], ownerId: string, id: string) => {
  const value = store.staged(internalAssetOwner(type, ownerId), id)?.internal;
  if (value && value.type !== type) throw new Error("Invalid internal asset metadata");
  return value;
};
export const assetMetadataEntry = (ownerId: string, id: string, internal: InternalAssetMetadata): StagedEntry => ({
  owner: internalAssetOwner(internal.type, ownerId),
  operation: id,
  expected: [],
  internal,
});
