import type { ResourceAnchor } from "./resources";
import type { ExtensionHarnessInput, SessionSubmissionInput, SessionSubmissionReceipt } from "./sessions";

/** Version 1 is prompt-only model inference. No tools (including shell, network,
 * MCP/apps or host commands), workspace reads/writes, inherited credentials or
 * further submissions are permitted. Native enforcement must be qualified before
 * support is advertised; instructions and configuration claims are insufficient. */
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

export interface RestrictedSessionCapabilityV1 {
  contractVersion: 1;
  supported: boolean;
  reason?: string;
}

export interface RestrictedSessionQualifiedTargetV1 {
  contractVersion: 1;
  /** Opaque identity scoped to caller owner/project/extension/device and the fresh provider policy. */
  id: string;
  label: string;
  harness: ExtensionHarnessInput & { model: string };
}

/** Optional until host admission and a provider are qualified. Absence means
 * unsupported: callers must never fall back to ordinary session creation.
 * Host keys are scoped to owner, extension and project. The effective immutable
 * restriction and limits survive retries/restart and cannot be weakened through
 * continuation, steering, native commands or fork. Deadlines terminate native
 * work and cleanup is acknowledged before terminal cancellation is reported. */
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
