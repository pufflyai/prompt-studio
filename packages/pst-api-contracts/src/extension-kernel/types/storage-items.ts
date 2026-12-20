import type { ExtensionAssetsApi } from "./assets";
import type { JsonObject, JsonValue } from "./json";
import type { ExtensionResourcesApi as LegacyResourcesApi, ResourceIdentity } from "./resources";
import type { ExtensionBlobInput, ExtensionBlobRef, ExtensionBlobsApi } from "./storage";
import type { RecordReadModels } from "./storage-read-models";

/** Host-issued observation of one project space and epoch; never a wall-clock timestamp. */
export type RecordPosition = string;
/** Opaque seek position bound to the owner and query that produced it. */
export type RecordCursor = string;
export type RecordPointer = string;

export interface RecordKindIndex {
  equality?: readonly string[];
  orderBy?: readonly string[];
}

export interface RecordKindDeclaration {
  indexes?: readonly RecordKindIndex[];
  /** JSON Pointer paths whose string values merge as collaborative text. */
  text?: readonly RecordPointer[];
  /** Field containing the role:target reference map. */
  refs?: string;
  /** Used by the later one-time legacy-home upgrade, never by ordinary writes. */
  upgrade?:
    | { prefix: string; kv?: never; collection?: never }
    | { kv: true; prefix?: never; collection?: never }
    | { collection: string; prefix?: never; kv?: never };
}

export type RecordKindDeclarations = Readonly<Record<string, RecordKindDeclaration>>;

export type RecordTextOperation =
  | { kind: "text.insert"; index: number; text: string }
  | { kind: "text.delete"; index: number; count: number };

export type RecordEdit =
  | {
      id: string;
      kind: string;
      set?: Record<RecordPointer, JsonValue>;
      unset?: RecordPointer[];
      text?: Record<RecordPointer, RecordTextOperation[]>;
    }
  | { id: string; kind: string; replace: JsonObject }
  | { id: string; kind: string; delete: true };

export interface RecordView {
  /** Plain identity within this owner; another extension may use the same string. */
  id: string;
  kind: string;
  value: JsonObject;
  rev: number;
  at: RecordPosition;
}

export interface RecordWindowQuery {
  kind: string;
  where?: Record<string, JsonValue>;
  orderBy?: string;
  desc?: boolean;
  limit: number;
  after?: RecordCursor;
  count?: boolean;
}

export interface RecordWindow {
  rows: RecordView[];
  total?: number;
  next: RecordCursor | null;
  at: RecordPosition;
}

/** One complete bounded window; sequence increases within this subscription. */
export interface RecordWindowUpdate extends RecordWindow {
  seq: number;
}

export interface RecordPath {
  id: string;
  path: RecordPointer;
}

export type RecordOutcome =
  | { operationId: string; state: "saved-locally" | "waiting-to-sync" | "offline" }
  | { operationId: string; state: "synced"; dropped?: RecordPath[] }
  | { operationId: string; state: "refused"; conflicts: RecordPath[] };

export interface RecordCommit {
  operationId: string;
  edits: RecordEdit[];
  /** Local admission only. Require unchanged live records at their reads, or absence for null. */
  localGuards?: { id: string; at: RecordPosition | null }[];
  conditional?: boolean;
  /** A read's at token supplies the base; otherwise the current position is used. */
  observed?: RecordPosition;
}

export interface RecordMigrationIds {
  id(key: string, prefix?: string): string;
  position(rank: number, key: string): string;
}

export interface ResourceRecordInput {
  /** Declared storage kind, distinct from the resource declaration's kind. */
  record: { kind: string; value: JsonObject };
  /** Caller-chosen identity, for example records.ids.derive(...). */
  id?: string;
  idPrefix?: string;
}

export interface ResourceAllocateInput extends ResourceRecordInput {
  /** The extension's resource declaration, which supplies the readable prefix. */
  kind: string;
  operationId: string;
}

export interface ResourceAllocateManyInput {
  kind: string;
  operationId: string;
  /** One to 1000 initial records, authored with their numbers in one atomic save. */
  records: ResourceRecordInput[];
}

/** New-version allocation creates the record and core-owned number together. */
export interface RecordsResourcesApi extends Omit<LegacyResourcesApi, "allocate" | "allocateMany"> {
  allocate(input: ResourceAllocateInput): Promise<ResourceIdentity>;
  allocateMany(input: ResourceAllocateManyInput): Promise<ResourceIdentity[]>;
}

/** File groups are local to the same project and owner as the command. */
export type RecordFileScope = { type: "project" } | { type: string; id: string };

export interface RecordFilesApi extends ExtensionBlobsApi {
  put(input: ExtensionBlobInput, scope?: RecordFileScope): Promise<ExtensionBlobRef>;
  list(scope?: RecordFileScope): Promise<ExtensionBlobRef[]>;
}

/** Storage surface for the new records API; file and asset bytes retain their owners. */
export interface RecordsStorageApi {
  records: Records;
  assets: ExtensionAssetsApi;
  files: RecordFilesApi;
}

export type ExtensionStorageApi = RecordsStorageApi;
export type ExtensionResourcesApi = RecordsResourcesApi;

/** One owner's records in the bound project space; all writes are locally durable. */
export interface Records {
  /** Bound project used to address imported project keys and collection items. */
  readonly projectId: string;
  /** Bounded reads over this owner's admitted declarations. */
  readModels: RecordReadModels;
  ids: {
    create(prefix?: string): string;
    /** Deterministic UUIDv8 under the current run, project, space and owner. */
    derive(n: number | string): string;
  };
  positions: { between(before: string | null, after: string | null): string };
  get(id: string): Promise<RecordView | undefined>;
  /** Only deleted is final. Live or unknown IDs have no deletion state. */
  deletion(id: string): Promise<"pending" | "deleted" | undefined>;
  /** At most 100 identities, preserving input order; tombstones read as missing. */
  getMany(ids: string[]): Promise<(RecordView | undefined)[]>;
  query(query: RecordWindowQuery): Promise<RecordWindow>;
  count(query: {
    kind: string;
    where?: Record<string, JsonValue>;
    groupBy?: string;
  }): Promise<number | Record<string, number>>;
  refs(
    id: string,
    options: { dir: "in" | "out"; role?: string; limit?: number },
  ): Promise<{ src: string; role: string; dst: string }[]>;
  /** Resolve after local durability; poll outcome for the ordered result. */
  commit(input: RecordCommit): Promise<RecordOutcome>;
  /** Unknown, evicted or unconfirmed results are never inferred successful. */
  outcome(operationId: string): Promise<RecordOutcome | undefined>;
  watch(
    query: RecordWindowQuery,
    listener: (update: RecordWindowUpdate) => void,
    options?: { signal?: AbortSignal },
  ): () => void;
  /** Whether this source may also migrate legacy records arriving after the version marker. */
  canMigrate(): Promise<boolean>;
  migrate(version: number, run: (previous: number, ids: RecordMigrationIds) => Promise<void>): Promise<void>;
}
