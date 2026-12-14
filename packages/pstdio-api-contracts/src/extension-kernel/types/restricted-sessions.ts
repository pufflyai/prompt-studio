import type { ResourceAnchor } from "./resources";
import type { ExtensionHarnessInput, SessionSubmissionInput, SessionSubmissionReceipt } from "./sessions";

/** @deprecated Use SessionSubmissionInput for ordinary session requests. */
export interface RestrictedSessionInputV1 {
  contractVersion: 1;
  key: string;
  title: string;
  harness: ExtensionHarnessInput;
  workspaceId: string;
  prompt: string;
  anchors?: ResourceAnchor[];
  /** Optional fresh caller-record guard, checked atomically only for new admission. */
  precondition?: SessionSubmissionInput["precondition"];
  /** Explicit owner-selected target, independently re-resolved by the host. Never selects a fallback. */
  qualifiedTargetId?: string;
  limits: { timeoutMs: number; maxOutputBytes: number };
}

/** @deprecated This draft capability is unavailable. */
export interface RestrictedSessionCapabilityV1 {
  contractVersion: 1;
  supported: boolean;
  reason?: string;
}

/** @deprecated This draft capability is unavailable. */
export interface RestrictedSessionQualifiedTargetV1 {
  contractVersion: 1;
  /** Opaque identity scoped to caller owner/project/extension/device and the fresh provider policy. */
  id: string;
  label: string;
  harness: ExtensionHarnessInput & { model: string };
}

/** @deprecated Use ExtensionSessionsApi.submissions and ExtensionSessionsApi.history for ordinary reviews. */
export interface RestrictedSessionsApi {
  /** Bounded, authorized plain text from exactly one host request. Excludes tools
   * and reasoning; returned IDs are the only permitted candidate provenance. */
  source(input: { sessionId: string; requestId: string; maxBytes: number }): Promise<{
    projectId: string;
    deviceId: string;
    sessionId: string;
    requestId: string;
    messages: { id: string; text: string }[];
  }>;
  capability(input: { harnessId: string }): Promise<RestrictedSessionCapabilityV1>;
  /** Owner-visible exact review destination/model. Absence means explicit selection is unavailable. */
  qualifiedTarget?(input: { harnessId: string }): Promise<RestrictedSessionQualifiedTargetV1 | null>;
  /** Bounded provider metadata for an explicit owner chooser. A page may contain no qualified targets. */
  qualifiedTargets?(input: { limit?: number; cursor?: string }): Promise<{
    items: RestrictedSessionQualifiedTargetV1[];
    nextCursor: string | null;
  }>;
  submit(input: RestrictedSessionInputV1): Promise<SessionSubmissionReceipt>;
  get(input: { key: string }): Promise<SessionSubmissionReceipt | null>;
  /** Only a successful terminal request returns output. The host excludes tool,
   * reasoning and other-request parts, and enforces the submitted UTF-8 byte cap.
   * Output bytes remain in authoritative host conversation/file storage. */
  output(input: { key: string }): Promise<{ receipt: SessionSubmissionReceipt; text: string } | null>;
  /** Fence queued admission and await effective native cancellation/cleanup. */
  cancel(input: { key: string }): Promise<void>;
}
