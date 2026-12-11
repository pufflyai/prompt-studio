/** Internal ciphertext discovery/cache metadata in staged; asset bytes remain files. */
export interface StoredAssetIdentity {
  sha256: string;
  byteLength: number;
  mediaType: string;
}
export interface StoredAssetDescriptor {
  ownerId: string;
  asset: StoredAssetIdentity;
  blobId: string;
  encrypted: StoredAssetIdentity;
}
export type AssetByteDomain = "original" | "cipher";
export type InternalAssetMetadata =
  | {
      type: "asset-reference";
      ownerId: string;
      asset: StoredAssetIdentity;
      current: string | null;
      versions: { reference: StoredAssetDescriptor; held: boolean }[];
    }
  | { type: "asset-blob"; ownerId: string; asset: StoredAssetIdentity; blobId: string }
  | { type: "page-assets"; pageId: string; bucket: number; references: StoredAssetDescriptor[] }
  | {
      type: "cipher-transfer";
      ownerId: string;
      operationId: string;
      expected: StoredAssetIdentity;
      domain?: AssetByteDomain;
      status: "staging" | "complete";
    };
