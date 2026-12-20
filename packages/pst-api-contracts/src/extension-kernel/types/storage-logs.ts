import type { Json, StorageLogEntry, StorageLogPage, StorageLogRead } from "pstdio-sync-contracts";
import type { StorageScope } from "./storage";
import type { RecordKindDeclarations } from "./storage-items";
import type { RecordReadModelBundle } from "./storage-read-models";

export type {
  StorageLogDefinition,
  StorageLogEntry,
  StorageLogPage,
  StorageLogRead,
  StorageTextDeclaration,
} from "pstdio-sync-contracts";
export interface ExtensionStorageDeclaration {
  /** The records API declares kinds before contributions execute. */
  kinds?: RecordKindDeclarations;
  /** Finite recipes are prepared with their source before the runtime is admitted. */
  readModels?: readonly RecordReadModelBundle[];
}
export interface ExtensionLogApi {
  append(value: Json, options?: { id?: string }): Promise<StorageLogEntry>;
  read(options?: StorageLogRead): Promise<StorageLogPage>;
  /** Follow locally durable and newly downloaded entries. Cancellation releases the subscription. */
  follow(options?: { after?: string | 0; signal?: AbortSignal }): AsyncIterable<StorageLogEntry>;
}
export interface ExtensionLogOptions {
  scope?: StorageScope;
}
