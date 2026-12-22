import type { NativeEvidenceRef } from "./evidence-types";
import type { NativeSourceAdmission } from "./host-turn";
import type { NativeContext, NativeSigner } from "./metadata-types";

export interface NativeContextOperation {
  readonly context: NativeContext;
  readonly signer: NativeSigner;
  readonly admission: NativeSourceAdmission;
}
export interface NativePosition {
  readonly epoch: number;
  readonly appliedSeq: number;
  readonly appliedPos: number;
}
export type NativeExposureResult =
  | {
      kind: "snapshot";
      context: NativeContext;
      state: string;
      exposureBasis: NativeContext["basis"];
      position: NativePosition;
      readiness: "ready" | "provisional";
      disposition: "active" | "held" | "unknown";
    }
  | { kind: "held" | "unknown" | "retired"; reason: string; recovery?: NativeEvidenceRef };

export interface NativeParentProof {
  readonly context: NativeContext;
  readonly memberSequence: number;
}
export interface NativeChildRegistration {
  readonly basis: NativeContext["basis"];
  readonly family: NativeContext["family"];
  readonly writer: NativeContext["writer"];
  readonly lineageId: string;
  readonly originalState: string;
  readonly parents: readonly NativeParentProof[];
  readonly signer: NativeSigner;
  readonly admission: NativeSourceAdmission;
}
export type NativeRegistrationResult =
  | { kind: "registered"; context: NativeContext }
  | { kind: "held" | "unknown" | "retired"; reason: string };
