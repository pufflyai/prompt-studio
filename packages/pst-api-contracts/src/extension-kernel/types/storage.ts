import type { SharedEdit, StorageSaveOutcome } from "pstdio-sync-contracts";
import type { ExtensionAssetsApi } from "./assets";
import type { JsonObject } from "./json";
import type { ResourceRef } from "./resources";
import type { ExtensionLogApi, ExtensionLogOptions } from "./storage-logs";
import type { ExtensionRecordsApi } from "./storage-records";

/** @deprecated Use storage.records with stable record IDs and grouped commits. */
export interface ExtensionStorageCollectionApi<TItem = unknown> {
  /** Read the value and its observed revision together for a subsequent update. Prefer records for new data. */
  read(id: string): Promise<{ value: TItem; revision: string } | undefined>;
  get(id: string): Promise<TItem | undefined>;
  list(): Promise<TItem[]>;
  /** @deprecated Use storage.records.commit. */
  put(id: string, value: TItem): Promise<void>;
  /** @deprecated Use storage.records.commit. Throws if the item was deleted. */
  update(id: string, value: TItem): Promise<void>;
  /** Atomically update only if the value still has the revision returned by read. False for changed or deleted items. */
  updateIfUnchanged(id: string, revision: string, value: TItem): Promise<boolean>;
  createIfAbsent(id: string, value: TItem): Promise<boolean>;
  deleteIfValue(id: string, value: TItem): Promise<boolean>;
  create(value: TItem): Promise<TItem & { id: string }>;
  delete(id: string): Promise<void>;
  attachments(itemId: string): ExtensionBlobsApi;
}

export type StorageScope =
  | { type: "project" }
  | { type: "resource"; resource: ResourceRef }
  | { type: string; id: string };

export interface ExtensionStorageMigration {
  /** Import a zero-based rank deterministically. A stable unique item key separates equal ranks on offline devices. */
  position(rank: number, key: string): string;
  /** Derive the same ID from a stable source key. A prefix selects lossless, case-sensitive Base62 output. */
  id(key: string, prefix?: string): string;
  /**
   * Move every item of the deprecated `collection(name)` in this scope to `records.id(keyPrefix + itemId)`.
   * The item value becomes the record value; text history and native text bindings move with it, and
   * `sortOrder` is dropped. Old-format collection calls and late old-format writes reach the moved
   * records. Safe to retry. Only valid while this migration runs.
   */
  moveCollection(name: string, options: { keyPrefix: string }): Promise<{ moved: number }>;
}

export interface ExtensionStoragePositionsApi {
  /** Create a unique position between neighbours. Omit either end; compare with < and >, not localeCompare. */
  between(before?: string, after?: string): string;
}

export interface ExtensionStorageTextApi {
  /** Save these text insertions/deletions as one atomic record group. */
  edit(edits: Extract<SharedEdit, { kind: "text.insert" | "text.delete" }>[]): Promise<StorageSaveOutcome>;
}

export interface ExtensionStorageApi {
  /** Device-local, extension-owned text. Never synced or retained in project recovery/history.
   * Requires verified invocation identity and an independently local project. Feature-detect on older hosts.
   * Never copy these values or their source references into shared records, logs, receipts or run context. */
  private?: {
    version: 1;
    read(key: string): Promise<string | undefined>;
    write(key: string, text: string): Promise<void>;
    delete(key: string): Promise<void>;
  };
  /** Observe committed structured records in this project and extension, including local signed-out writes.
   * IDs are opaque records.id() identities. Missing scope is conservative. Subscribe before a finite read. */
  observe(
    changed: (change: { recordIds?: readonly string[] }) => void,
    options?: { recordIds?: readonly string[]; signal?: AbortSignal },
  ): { close(): void };
  /** Whether this source may run data upgrades now; false when the synced extension owns migrations. */
  canMigrate(): Promise<boolean>;
  /** Upgrade this storage scope once. Saves the version after success; failed work must be safe to retry. */
  migrate(
    version: number,
    run: (previousVersion: number, migration: ExtensionStorageMigration) => Promise<void>,
  ): Promise<void>;
  /** Create a UUIDv7. A prefix selects lossless, case-sensitive Base62 output. Use migration.id for imports. */
  ids: { create(prefix?: string): string };
  positions: ExtensionStoragePositionsApi;
  /** Read retained records from a removed schema, restricted to this project and instance. */
  readLegacy(source: string): Promise<{ version: string; records: JsonObject[] } | undefined>;
  records: ExtensionRecordsApi;
  /** Edit an explicitly declared text field, addressed by a JSON Pointer in the record value. */
  text(recordId: string, field: string): ExtensionStorageTextApi;
  /** Open a declared append-only log in this scope, or an explicit project/resource scope. */
  log(name: string, options?: ExtensionLogOptions): ExtensionLogApi;
  assets: ExtensionAssetsApi;
  scope(scope: StorageScope): ExtensionStorageApi;
  files: ExtensionBlobsApi;
  /** @deprecated Use records.read to keep the observed revision with the value. */
  get<T = unknown>(key: string): Promise<T | undefined>;
  /** @deprecated Use records.commit. */
  set<T = unknown>(key: string, value: T): Promise<void>;
  /** @deprecated Use records.commit with deleted: true. */
  delete(key: string): Promise<void>;
  /** @deprecated Use records with stable record IDs and grouped commits. */
  collection<TItem = unknown>(name: string): ExtensionStorageCollectionApi<TItem>;
}

export interface ExtensionBlobRef {
  id: string;
  name: string;
  mimeType: string | null;
  size: number;
  hash: string | null;
  url: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExtensionBlobInput {
  name: string;
  data: Uint8Array | ArrayBuffer;
  mimeType?: string | null;
}

export interface ExtensionBlobsApi {
  put(input: ExtensionBlobInput): Promise<ExtensionBlobRef>;
  /** Replace an existing file's bytes while retaining its identity and scope. */
  update(id: string, input: ExtensionBlobInput): Promise<ExtensionBlobRef>;
  get(id: string): Promise<ExtensionBlobRef | undefined>;
  getBytes(id: string): Promise<Uint8Array>;
  list(): Promise<ExtensionBlobRef[]>;
  delete(id: string): Promise<void>;
  urlFor(id: string): string;
}
