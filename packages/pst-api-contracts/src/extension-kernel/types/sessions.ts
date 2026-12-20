import type { HarnessOperation, HarnessOperationResponse } from "../../harness-commands";
import type {
  CombineQueuedFollowUpsInput,
  PendingQueuedFollowUpsResponse,
  QueuedFollowUpRequest,
  QueuedSteeringResult,
  SteerQueuedFollowUpInput,
  UpdateQueuedFollowUpInput,
} from "../../queued-follow-ups";
import type { SessionMessageSource } from "../../session-messages";
import type { SessionAttachmentRef, SessionDetails, SessionFollowUpRequest, SessionStatus } from "../../sessions";
import type { ResourceAnchor, ResourceRef } from "./resources";
import type { RestrictedSessionsApi } from "./restricted-sessions";
import type { ExtensionSessionControlsApi } from "./session-controls";
import type { SessionHistoryApi } from "./session-history";

export type SessionExitCause =
  | "completed"
  | "user_stop"
  | "request_aborted"
  | "worker_lost"
  | "host_shutdown"
  | "timeout"
  | "failed"
  | "unknown";
export interface SessionRunSnapshot {
  status: string;
  startedAt: string | null;
  endedAt: string | null;
}

export interface SessionExit {
  cause: SessionExitCause;
  startedAt: string | null;
  endedAt: string;
}

export interface ExtensionSessionUsage {
  /** @deprecated Use inputTokens. */
  input_tokens: number;
  /** @deprecated Use outputTokens. */
  output_tokens: number;
  /** @deprecated Use cacheReadTokens. */
  cache_read_tokens: number;
  /** @deprecated Use cacheWriteTokens. */
  cache_write_tokens: number;
}

export interface ExtensionSession {
  changePositions?: import("../../sessions").SessionChangePositions;
  /** The device that owns execution. Present on synced personal sessions. */
  device?: { ownerId: string; id: string; name: string };
  id: string;
  title: string;
  status: SessionStatus;
  archived: boolean;
  agent: string | null;
  cwd: string | null;
  lastSelectedModel: string | null;
  workspaceId: string | null;
  originalSessionId: string | null;
  createdAt: string;
  updatedAt: string;
  lastRequestStarted: string | null;
  lastRequestEnded: string | null;
  /** Available when reading a session by ID. */
  lastExit?: SessionExit | null;
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  } | null;
}

/** @deprecated Use ExtensionSession. Snake-case fields are removed in 0.45. */
export interface ExtensionSessionSummary {
  id: string;
  title: string;
  status: SessionStatus;
  archived: boolean;
  agent: string | null;
  /** @deprecated Use lastSelectedModel. */
  last_selected_model: string | null;
  /** @deprecated Use workspaceId. */
  workspace_id: string | null;
  /** @deprecated Use originalSessionId. */
  original_session_id: string | null;
  /** @deprecated Use createdAt. */
  created_at: string;
  /** @deprecated Use updatedAt. */
  updated_at: string;
  /** @deprecated Use lastRequestStarted. */
  last_request_started: string | null;
  /** @deprecated Use lastRequestEnded. */
  last_request_ended: string | null;
  /** @deprecated Read links through resources. */
  anchors_json: ResourceAnchor[];
  /** Totals at the last conversation save. Null when no usage was recorded. */
  usage: ExtensionSessionUsage | null;
}

export interface ExtensionSessionQuery {
  /** Resolve a bounded selection by stable identity. */
  ids?: string[];
  /** Case-insensitive literal title substring, applied before pagination. */
  search?: string;
  status?: SessionStatus[];
  agent?: string;
  workspaceId?: string;
  anchor?: Pick<ResourceRef, "type" | "id" | "extensionId" | "projectId">;
  /** Include sessions in workspaces linked to the anchor, in the same deduplicated page. */
  includeWorkspaceAnchors?: boolean;
  /** Default created. All orders use id descending to break ties. */
  orderBy?: "created" | "lastActivity" | "updated";
  /** Inclusive ISO timestamp bounds. */
  createdFrom?: string;
  createdTo?: string;
  updatedFrom?: string;
  includeArchived?: boolean;
  /** Default 50. Clamped to 1..200. */
  limit?: number;
  cursor?: string;
}

export interface ExtensionSessionPage {
  /** Newest first by the requested order, then id descending. */
  items: (ExtensionSession & ExtensionSessionSummary)[];
  nextCursor: string | null;
}

/** @deprecated Use ExtensionSession. */
export interface ExtensionSessionResource {
  type: "session";
  id: string;
  title: string;
  status: SessionStatus;
  agent?: string | null;
}

export interface SessionSubmissionInput {
  /** Stable caller key, scoped by the host to owner, extension and project. */
  key: string;
  target:
    | { kind: "new"; title: string; workspaceId: string; harness: ExtensionHarnessInput; anchors?: ResourceAnchor[] }
    | {
        kind: "existing";
        sessionId: string;
        expectedRun?: SessionRunSnapshot;
        /**
         * Deliver into the session's running request when its harness accepts live input, instead of
         * queueing a new turn. The receipt then reports that request: its `requestId`, status and
         * reply. Otherwise the prompt is queued as usual. Ignored with `expectedRun`.
         */
        steer?: boolean;
        /** Join only this request while it is active. Otherwise queue a separate turn. */
        steerIfRequestId?: string;
      };
  /** Compare this extension's saved record revision in the admission transaction before enqueueing. */
  precondition?: { recordId: string; revision: string };
  /** Compare 1–32 more records from this extension in the same admission transaction.
   * All guards must match for new work; accepted receipts recover regardless of guards. */
  preconditions?: { recordId: string; revision: string }[];
  prompt: string;
  attachments?: SessionAttachmentRef[];
}

export interface SessionSubmissionReceipt {
  key: string;
  projectId: string;
  deviceId: string;
  sessionId: string;
  requestId: string;
  status: "accepted" | "queued" | "running" | "awaiting-input" | "completed" | "failed" | "cancelled";
  /** Normalized assistant message IDs belonging only to this request. */
  assistantMessageIds: string[];
  exitCause?: string;
}

export interface SessionSubmissionsApi {
  submit(input: SessionSubmissionInput): Promise<SessionSubmissionReceipt>;
  get(input: { key: string }): Promise<SessionSubmissionReceipt | null>;
}

export interface ExtensionSessionsApi extends ExtensionSessionControlsApi {
  /** Available in the Records host. */
  actions?: {
    /** Append a private note to the verified request. The host supplies all identity fields. */
    record(input: { kind: string; summary: string }): Promise<void>;
    /** Newest 50 command notes in this project's local session log. */
    recent(
      sessionId: string,
    ): Promise<
      { id: string; extensionId: string; requestId: string; kind: string; summary: string; createdAt: string }[]
    >;
  };
  submissions: SessionSubmissionsApi;
  /** @deprecated Use submissions and history for ordinary reviews. This draft capability is unavailable. */
  restricted?: RestrictedSessionsApi;
  history: SessionHistoryApi;
  getQueuedFollowUps(sessionId: string): Promise<PendingQueuedFollowUpsResponse>;
  updateQueuedFollowUp(
    sessionId: string,
    queuePosition: number,
    input: UpdateQueuedFollowUpInput,
  ): Promise<QueuedFollowUpRequest>;
  combineQueuedFollowUps(
    sessionId: string,
    queuePosition: number,
    input: CombineQueuedFollowUpsInput,
  ): Promise<QueuedFollowUpRequest>;
  steerQueuedFollowUp(
    sessionId: string,
    queuePosition: number,
    input: SteerQueuedFollowUpInput,
  ): Promise<QueuedSteeringResult>;
  get(id: string): Promise<
    | (ExtensionSession &
        ExtensionSessionSummary & {
          /** @deprecated Use lastExit. */
          last_exit?: SessionExit | null;
        } & SessionDetails)
    | null
  >;

  query(input?: ExtensionSessionQuery): Promise<ExtensionSessionPage>;

  create(input: {
    /** Choose a run-derived UUID for retry-safe creation. An existing ID is refused. */
    id?: string;
    title: string;
    prompt?: string;
    harness?: ExtensionHarnessInput;
    workspaceId?: string;
    /** Omit for this host, or use an account device returned by account.devices(). */
    deviceId?: string;
    anchors?: ResourceAnchor[];
    attachments?: SessionAttachmentRef[];
    originalSessionId?: string;
    source?: SessionMessageSource;
    operation?: HarnessOperation;
  }): Promise<
    ExtensionSession &
      ExtensionSessionSummary &
      ExtensionSessionResource & { operationResult?: HarnessOperationResponse }
  >;

  followup(input: {
    sessionId: string;
    source?: SessionMessageSource;
    prompt?: string;
    attachments?: SessionAttachmentRef[];
    harness?: ExtensionHarnessInput;
    questionResponse?: SessionFollowUpRequest["questionResponse"];
    summaryFromSessionId?: string;
    summaryFormat?: "brief" | "detailed";
    summaryRole?: "assistant" | "all";
    /** Refuse automatic continuation if execution changed. */
    expectedRun?: SessionRunSnapshot;
  }): Promise<void>;

  /** Cancel a project session and its queued follow-ups. Waits for harness stop acknowledgement when supported. */
  stop(sessionId: string): Promise<void>;

  /** @deprecated Use resources.addAnchors with a session reference. */
  addAnchors(sessionId: string, anchors: ResourceAnchor[]): Promise<void>;
  /** @deprecated Use resources.removeAnchors with a session reference. */
  removeAnchors(sessionId: string, refs: ResourceRef[]): Promise<void>;
}

export interface ExtensionHarnessInput {
  harnessId: string;
  model?: string;
  /** Run params the harness declares for the model, such as reasoning effort. They override the project's defaults. */
  params?: Record<string, string | boolean>;
}
