import type { SaveOutcome } from "../engine/state";
import type { NativeFieldBinding, NativeRecordAddress } from "./binding";
import type { NativeConditionReference } from "./condition-witness";
import type { NativeEvidenceRef } from "./evidence-types";
import type { NativeNormalization } from "./span-types";

export interface NativeIssuerReference {
  format: 1;
  homeId: string;
  localAuthorityId: string;
  scopeId: string;
  issuerId: string;
  keyId: string;
  secretRef: string;
  keyCheck: string;
}
export interface NativeSigned<T> {
  body: string;
  mac: string;
  readonly valueType?: T;
}
export interface NativeSigner {
  readonly ref: Readonly<NativeIssuerReference>;
  assertActive(): void;
  sign<T>(value: T): NativeSigned<T>;
  verify<T>(signed: NativeSigned<T>): T;
}
export interface NativeGraphReference {
  normalization: NativeNormalization;
  file: NativeEvidenceRef;
  digest: string;
}
export interface NativeBodyReference {
  file: NativeEvidenceRef;
  saveHash: string;
  changesHash: string;
}
interface NativeRow {
  format: 1;
  id: string;
  binding: NativeFieldBinding;
  localAuthorityId: string;
  revision: number;
}
export interface NativeSource extends NativeRow {
  type: "native-source";
  generation: string;
  active: boolean;
  issuer: NativeIssuerReference;
}
export interface NativeBasis extends NativeRow {
  type: "native-basis";
  sourceId: string;
  graph: NativeGraphReference;
  canonical: NativeGraphReference;
  accepted: boolean;
  position: number;
  requirements: string[];
  mac: string;
}
export interface NativeWriter {
  draftUUID: string;
  clientID: number;
}
export interface NativeLineage extends NativeRow {
  type: "native-lineage";
  sourceId: string;
  lineageId: string;
  basisId: string;
  familyHash: string;
  writer: NativeWriter;
  sequence: number;
  rawHash: string | null;
  rawFrame?: NativeEvidenceRef;
  draft?: NativeGraphReference;
  attemptId?: string;
  status: "active" | "held" | "unknown" | "retired";
  /** Support introduced only by completion, never original raw provenance. */
  completionRequirements: string[];
  latestCarrier: string | null;
  transitions: string[];
}
export interface NativeIntent extends NativeRow {
  type: "native-intent";
  lineageId: string;
  sequence: number;
  rawHash: string;
  rawFrame: NativeEvidenceRef;
  /** Scalar provenance permits exact request-hash validation without hydrating its auxiliary body. */
  originalAt: number;
  original: NativeBodyReference;
  originalCondition?: NativeConditionReference;
  draft?: NativeGraphReference;
  body?: NativeBodyReference;
  carrierId?: string;
  disposition: "held" | "ready" | "unknown" | "retired";
  /** Exact selected raw dependencies (including the immutable original basis). */
  requirements: string[];
}
export interface NativeRequirement extends NativeRow {
  type: "native-requirement";
  producer: string;
  aliases: string[];
  body: NativeBodyReference;
  graph: NativeGraphReference;
  status: "pending" | "covered" | "refused" | "dropped" | "unconfirmed" | "unknown";
  observed?: { device: string; saveId: string; position: number; outcome: SaveOutcome };
}
export interface NativeCarrierComponent {
  lineageId: string;
  intentId: string;
  sourceId: string;
  basisId: string;
  rawFrame: NativeEvidenceRef;
  draft: NativeGraphReference;
  requirements: string[];
}
export interface NativeAssignmentSeal {
  counter: number;
  epoch: number;
  manifest: string | null;
  bodyHash: string;
  aliases: string[];
}
export interface NativeCarrier extends NativeRow {
  type: "native-carrier";
  body: NativeBodyReference;
  graph: NativeGraphReference;
  condition?: NativeConditionReference;
  components: NativeCarrierComponent[];
  phase: "ready" | "assigned" | "settled" | "continued" | "retained";
  everAssigned: boolean;
  epoch: number;
  seal?: NativeAssignmentSeal;
  outcome?: SaveOutcome | { status: "unconfirmed" };
  continuationOf?: string;
  continuedBy?: string;
  retention?: {
    transitionId: string;
    reason: "join" | "refound";
    previousEpoch: number;
    targetEpoch: number;
    targetManifest: string | null;
    bodyBacked: boolean;
  };
  receipt?: NativeSigned<NativeReceipt>;
}
export interface NativeOrigin extends NativeRow {
  type: "native-origin";
  producer: string;
  aliases: string[];
  requirementIds: string[];
}
export interface NativeTransition extends NativeRow {
  type: "native-transition";
  previousEpoch: number;
  nextEpoch: number;
  oldAccepted: NativeGraphReference;
  originalCarrierIds: string[];
  witness: {
    purpose: "join-intent" | "adoption";
    snapshot: NativeEvidenceRef;
    conditions: NativeConditionReference[];
    targetStateId: string | null;
    targetDigest: string;
    readToken: string;
  };
}
export interface NativePublishIntent extends NativeRow {
  type: "native-publish-intent";
  sourceId: string;
  targetStateId: string;
  targetEpoch: number;
  targetDigest: string;
  previousEpoch: number;
  previousSequence: number;
  readToken: string;
  snapshot: NativeEvidenceRef;
  oldAccepted: NativeGraphReference;
  conditions: NativeConditionReference[];
  carrierIds: string[];
  phase: "prepared" | "reported-won" | "observed-won" | "not-won";
}
/** Genuine LOCAL record deletion knowledge survives field/issuer and canonical resets. */
export interface NativeTerminalRecord {
  format: 1;
  type: "native-terminal-record";
  id: string;
  revision: number;
  record: NativeRecordAddress;
  kind: string;
  epoch: number;
  position: number;
  tombstoneHash: string;
}
export type NativeScopedMetadata =
  | NativeSource
  | NativeBasis
  | NativeLineage
  | NativeIntent
  | NativeRequirement
  | NativeCarrier
  | NativeOrigin
  | NativeTransition
  | NativePublishIntent;
export type NativeMetadata = NativeScopedMetadata | NativeTerminalRecord;
export type NativeMetadataType = NativeMetadata["type"];

export const nativeMetadataTypes = [
  "native-source",
  "native-basis",
  "native-lineage",
  "native-intent",
  "native-requirement",
  "native-carrier",
  "native-origin",
  "native-transition",
  "native-publish-intent",
  "native-terminal-record",
] as const satisfies readonly NativeMetadataType[];

export interface NativeBasisPayload {
  format: "records-t-v1";
  binding: NativeFieldBinding;
  localAuthorityId: string;
  sourceId: string;
  sourceGeneration: string;
  basisId: string;
  graph: NativeGraphReference;
  accepted: boolean;
  position: number;
  requirements: string[];
}
export interface NativeFamilyPayload {
  format: "records-t-v1";
  sourceId: string;
  sourceGeneration: string;
  issuerId: string;
  familyId: string;
  foundation: NativeGraphReference;
}
export interface NativeContext {
  format: "records-t-v1";
  binding: NativeFieldBinding;
  localAuthorityId: string;
  lineageId: string;
  basis: NativeSigned<NativeBasisPayload>;
  family: NativeSigned<NativeFamilyPayload>;
  writer: NativeWriter;
}
export interface NativeReceipt {
  format: "records-t-v1";
  normalization: NativeNormalization;
  lineageId: string;
  memberSequence: number;
  rawHash: string;
  saveId: string;
  saveHash: string;
  changesHash: string;
  fieldGraphHash: string;
}
