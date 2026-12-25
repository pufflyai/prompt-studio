export type NativeEvidenceKind =
  | "basis"
  | "graph"
  | "raw-frame"
  | "completed-save"
  | "condition-witness"
  | "transition-snapshot";

/** References only. Historical graph/frame/Save payloads never belong in staged SQL metadata. */
export interface NativeEvidenceRef {
  format: 1;
  scope: string;
  kind: NativeEvidenceKind;
  sha256: string;
  byteLength: number;
  payloadSha256: string;
  payloadByteLength: number;
}
export interface NativeEvidenceEntry {
  scope: string;
  sha256: string;
  name: string;
  temporary: boolean;
}
export interface NativeEvidenceRoots {
  /** False includes an unreadable/unaccounted owning Store. It vetoes destructive reconciliation. */
  complete: boolean;
  references: ReadonlyMap<string, NativeEvidenceRef>;
}

export class NativeEvidenceUnavailable extends Error {
  constructor(cause: unknown) {
    super("Native evidence is unavailable; its references and recovery must be retained", { cause });
  }
}

export const nativeEvidenceKey = (ref: Pick<NativeEvidenceRef, "scope" | "sha256">) => `${ref.scope}:${ref.sha256}`;

export interface NativeEvidenceIO {
  publish(ref: NativeEvidenceRef, bytes: Uint8Array, signal: AbortSignal): Promise<void>;
  read(ref: NativeEvidenceRef): Uint8Array;
  entries(scope: string): Promise<NativeEvidenceEntry[]>;
  remove(entry: NativeEvidenceEntry): Promise<void>;
}
