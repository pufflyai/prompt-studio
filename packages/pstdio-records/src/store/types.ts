import type { RecordState, Save } from "../core/types";
import type { NativeMetadata } from "../native/metadata-types";
import type { InternalAssetMetadata } from "./asset-metadata-types";

export const BUCKETS = 256;
export interface Meta {
  appliedPos: number;
  appliedSeq: number;
  epoch: number;
  saveN: number;
  counter: number;
  manifest: string | null;
  manifestUpTo: number;
  tailBytes: number;
  dirty: number[];
  pages: Record<string, string>;
  devices: Record<string, number>;
  quarantined: number[];
  joined: boolean;
  relayStateId: string | null;
  format: 2;
  legacy: Record<string, unknown> | null;
}
export const defaultMeta = () => {
  const meta: Meta = {
    appliedPos: 0,
    appliedSeq: 0,
    epoch: 0,
    saveN: 0,
    counter: 0,
    manifest: null,
    manifestUpTo: 0,
    tailBytes: 0,
    dirty: [],
    pages: {},
    devices: {},
    quarantined: [],
    joined: false,
    relayStateId: null,
    format: 2,
    legacy: null,
  };
  return meta;
};

export interface PendingEntry {
  save: Save;
  batch: number | null;
}

/** Local request admission, retained with pending or bounded terminal outcomes. */
export interface SaveAdmission {
  ownerId?: string;
  fingerprint: string;
  result?: unknown;
}

/** Asset identities only; bytes remain in file storage. */
export interface StagedEntry {
  owner: string;
  operation: string;
  expected: string[];
  assets?: { sha256: string; byteLength: number; mediaType: string }[];
  internal?: InternalAssetMetadata;
  /** Private native identities, file references and lifecycle facts only. */
  native?: NativeMetadata;
  cancelled?: number | null;
  at?: number;
}

export interface CommitBatch {
  /** Authored here, never a received or replayed batch. */
  localSave?: Save;
  clearBuckets?: number[];
  recoverLocal?: Save[];
  puts?: RecordState[];
  pendingAdd?: Save[];
  pendingRemove?: string[];
  pendingAssign?: { ids: string[]; counter: number };
  pendingReplace?: PendingEntry[];
  outcomes?: { save: string; status: string; detail: unknown }[];
  meta?: Partial<Meta>;
  stagedAdd?: StagedEntry[];
  stagedRemove?: { owner: string; operation: string }[];
}

export interface RefRow {
  src: string;
  role: string;
  dst: string;
}

export interface ReferenceQuery {
  id: string;
  dir: "in" | "out";
  limit: number;
  role?: string;
  owner?: string;
  kind?: string;
  dstPrefix?: string;
  after?: [string, string, string];
}
