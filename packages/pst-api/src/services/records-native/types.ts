import type { NativeFieldBinding } from "pstdio-records";

export interface NativeIssuerScope {
  field: NativeFieldBinding;
  replicaId: string;
}
/** Protected reference/verifier metadata only; never key bytes. */
export interface NativeIssuerRef {
  format: 1;
  homeId: string;
  localAuthorityId: string;
  scopeId: string;
  issuerId: string;
  keyId: string;
  secretRef: string;
  keyCheck: string;
}
export interface NativeSignedValue<T> {
  body: string;
  mac: string;
  /** Type witness only; no graph/frame payload is retained by this field. */
  readonly valueType?: T;
}
export interface NativeSignerLease {
  ref: Readonly<NativeIssuerRef>;
  assertActive(): void;
  sign<T>(value: T): NativeSignedValue<T>;
  verify<T>(signed: NativeSignedValue<T>): T;
  release(): void;
}
export interface NativeSecretReferences {
  /** Must cover ALL known Records files in this home, including closed private spaces. */
  complete: boolean;
  refs: ReadonlySet<string>;
}
export type NativeFallbackReason = "unsigned_runtime" | "keychain_unavailable" | "configured_file";

export class NativeIssuerUnavailable extends Error {
  constructor(
    readonly reason: "missing" | "damaged" | "foreign" | "provisioning" | "inaccessible",
    cause?: unknown,
  ) {
    super(`Native issuer ${reason}; existing references and drafts must be retained`, { cause });
  }
}

export interface NativeIssuerAllocation {
  ref: NativeIssuerRef;
  mode: "keychain" | "file";
  phase: "prepared" | "published";
}
