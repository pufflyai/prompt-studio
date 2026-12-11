import type { AssetByteDomain } from "pstdio-records";
import type { Asset, AssetReference } from "pstdio-sync-contracts";

export interface AssetUse {
  ownerId: string;
  asset: Asset;
}
export type ScopedAssetDescriptor = AssetReference & { ownerId: string };
export interface CipherTransfer {
  ownerId: string;
  operationId: string;
  expected: Asset;
  domain: AssetByteDomain;
  status: "staging" | "complete";
}
export interface RecordAssetCacheCleanup {
  ownerId: string;
  /** Ciphertext cache versions only; original immutable bytes are never candidates. */
  assets: Asset[];
  transfers: Pick<CipherTransfer, "operationId" | "domain">[];
}

/** Typed same-space metadata; neither outcome retention nor caller operation IDs own these rows. */
export interface RecordsAssetReferences {
  get(ownerId: string, asset: Asset): Promise<ScopedAssetDescriptor | undefined>;
  versions(ownerId: string, asset: Asset): Promise<ScopedAssetDescriptor[]>;
  /** Cipher bytes must be durable first. Null requires an absent current mapping. */
  set(reference: ScopedAssetDescriptor, expectedCurrent: string | null): Promise<boolean>;
  /** Authenticated received versions become current only when no current mapping exists. */
  remember(references: ScopedAssetDescriptor[]): Promise<void>;
  held(references: ScopedAssetDescriptor[]): Promise<Set<string>>;
  /** Marks only these exact versions; never confirms a replacement mapping by asset hash. */
  hold(references: ScopedAssetDescriptor[]): Promise<void>;
  /** Clears only matching blob versions/current pointers through a direct durable reverse lookup. */
  release(blobIds: string[]): Promise<void>;
  beginTransfer(
    ownerId: string,
    operationId: string,
    expected: Asset,
    domain?: AssetByteDomain,
  ): Promise<CipherTransfer>;
  getTransfer(ownerId: string, operationId: string, domain?: AssetByteDomain): Promise<CipherTransfer | undefined>;
  finishTransfer(ownerId: string, operationId: string, expected: Asset, domain?: AssetByteDomain): Promise<void>;
}

/** One exact SyncSpace/access lifetime. Public wrappers dynamically resolve their current instance. */
export interface RecordsAssetTransport {
  prepare(uses: AssetUse[], mode: "resume" | "reuse" | "resend", signal: AbortSignal): Promise<ScopedAssetDescriptor[]>;
  ingest(uses: AssetUse[], descriptors: ScopedAssetDescriptor[], signal: AbortSignal): Promise<void>;
  missing(blobIds: string[]): Promise<void>;
  ensureUploaded(ownerId: string, assets: Asset[], signal?: AbortSignal): Promise<void>;
  ensureLocal(ownerId: string, assets: Asset[], signal?: AbortSignal): Promise<void>;
  close(): Promise<void>;
}
