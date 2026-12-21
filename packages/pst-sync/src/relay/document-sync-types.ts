import type { ReadResult, StateEnvelope, StateInfo, UpdateEnvelope, UpdateResult } from "pst-sync-contracts";
import type { Doc } from "yjs";
import type { SyncSpace } from "../encryption";
import type { AssetStore, DocumentStore, StorageOwner } from "../shared";

export interface DocumentRelay {
  bridge?: {
    upgraded(): boolean;
    freeze(): Promise<void>;
    complete(head: number): Promise<void>;
  };
  read(after: number): Promise<ReadResult>;
  state(state: StateInfo): Promise<Uint8Array>;
  update(update: UpdateEnvelope): Promise<UpdateResult>;
  /** False means another device replaced the base state first. */
  replace(state: StateEnvelope): Promise<boolean>;
  /** Negotiates existing immutable manifest graph support; no leaf-upload fallback preserves edges. */
  manifestBlobs?(): Promise<{
    put(blobId: string, bytes: Uint8Array, children: string[]): Promise<void>;
    get(blobId: string, byteLength: number): Promise<Uint8Array>;
  }>;
  blobs?: {
    put(blobId: string, bytes: Uint8Array, progress?: (completedBytes: number) => void): Promise<void>;
    get(blobId: string): Promise<Uint8Array>;
    read?(blobId: string, offset: number): Promise<ReadableStream<Uint8Array>>;
  };
}
export interface SyncFailure {
  reason?: "source-history";
  kind: "update" | "state";
  id: string;
  envelope: unknown;
}
export interface DocumentSyncInput {
  /** A verified v1 document can prove its position again when this home converts. */
  checkpoint?: (sequence: number, state: Uint8Array) => Promise<void>;
  owner: StorageOwner;
  store: DocumentStore;
  space: SyncSpace;
  documentId: string;
  relay: DocumentRelay;
  /** A team publication reader may download but cannot found, push or checkpoint this stream. */
  canWrite?: () => Promise<boolean>;
  /** A download-only owner can retain local edits made while its tool was active. */
  trackReadOnlyChanges?: boolean | ((local: Doc, remote: Doc) => boolean);
  assets?: AssetStore;
  /** Owners with encrypted blob graphs retain their roots in the same document
   * envelopes. Upload acknowledgement precedes publication; downloads precede merge. */
  references?: {
    validate(document: Doc): void;
    upload(document: Doc): Promise<string[]>;
    download(document: Doc): Promise<void>;
  };
  quarantine(failure: SyncFailure): Promise<void>;
  limits?: { bytes: number; updates: number };
}

/** The relay's update frame is full; the client can publish the merged document as a latest state. */
export class DocumentUpdateTooLarge extends Error {}

/** A previously used blob has left relay storage after its grace period. */
export class DocumentBlobMissing extends Error {}

/** The relay refused an update or latest state because it no longer holds these blobs. */
export class DocumentBlobsMissing extends Error {
  constructor(readonly blobIds: string[]) {
    super(`Relay is missing ${blobIds.length} blob(s)`);
  }
}
