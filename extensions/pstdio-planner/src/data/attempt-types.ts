import type { ExtensionHarnessInput, JsonObject } from "@pstdio/sdk/extensions";

/** @deprecated Attempts have no lifecycle. Read ticket progress and revision evidence. */
export type AttemptState =
  | "implementing"
  | "review_ready"
  | "reviewing"
  | "approved"
  | "changes_requested"
  | "blocked"
  | "abandoned";

export interface ActorRef {
  type: "human" | "agent" | "automation";
  id: string;
  displayName: string;
  harnessId?: string;
  model?: string;
}

export interface AttemptReview {
  id: string;
  sessionId: string | null;
  /** @deprecated Historical Reports evidence. New outcomes use activityId. */
  reportId: string | null;
  activityId?: string;
  reviewedHeadSha: string;
  reviewer: ActorRef;
  state: "started" | "submitted" | "disconnected" | "failed" | "dismissed";
  verdict: "passed" | "changes_requested" | null;
  startedAt: string;
  completedAt: string | null;
  supersedesReviewId: string | null;
  /** The model requested when this review started. */
  harness?: ExtensionHarnessInput;
  /** The effective launch configuration, before any follow-ups change it. */
  resolvedHarness?: ExtensionHarnessInput;
}

export interface AttemptRevision {
  revision: number;
  baseSha: string;
  headSha: string;
  /** @deprecated Historical Reports evidence. New outcomes use changeRequestActivityId. */
  changeRequestReportId: string | null;
  changeRequestActivityId?: string;
  submittedAt: string;
  submittedBy: ActorRef;
  reviews: AttemptReview[];
}

export interface AttemptBlocker {
  phase: "implementation" | "review" | "workspace_setup";
  reason: string;
  sessionId: string | null;
  retryCount: number;
  lastActivityAt: string | null;
  createdAt: string;
}

export interface AttemptRecord {
  schemaVersion: 2;
  id?: string;
  workspaceId: string;
  workspaceShorthand: string;
  ticketId: string;
  ticketShorthand: string;
  implementationSessionId: string;
  /** Folder attempts have no Git base. */
  base: { workspaceId: string | null; headSha: string } | null;
  revisions: AttemptRevision[];
  implementationDisconnectRetries: number;
  reviewDisconnectRetries: number;
  blocker: AttemptBlocker | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewThread {
  id: string;
  workspaceId: string;
  revision: number;
  reviewId: string;
  path: string | null;
  startLine: number | null;
  endLine: number | null;
  side: "base" | "head" | null;
  originalBaseSha: string;
  originalHeadSha: string;
  severity: "critical" | "minor" | "suggestion";
  state: "open" | "resolved" | "outdated";
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: ActorRef | null;
}

export interface ReviewComment {
  id: string;
  reviewId: string;
  threadId: string;
  author: ActorRef;
  body: string;
  replyToCommentId: string | null;
  createdAt: string;
  editedAt: string | null;
}

export interface TicketAttemptSelection {
  ticketId: string;
  attemptId?: string;
  workspaceId: string;
  selectedBy: ActorRef;
  reviewRequestId: string | null;
  selectedAt: string;
}

export interface ReviewLaunchClaim {
  workspaceId: string;
  revision: number;
  reviewId: string;
  createdAt: string;
}

export type AttemptEventType =
  | "stack_updated"
  | "attempt_started"
  | "revision_submitted"
  | "review_started"
  | "review_submitted"
  | "review_disconnected"
  | "review_retried"
  | "review_dismissed"
  | "thread_created"
  | "comment_added"
  | "thread_resolved"
  | "thread_outdated"
  | "implementation_resumed"
  | "attempt_selected"
  | "attempt_blocked"
  | "attempt_abandoned"
  | "attempt_merged"
  | "stack_updated";

export interface AttemptTimelineEvent {
  attemptId?: string;
  activityId?: string;
  id: string;
  workspaceId: string;
  revision: number | null;
  type: AttemptEventType;
  actor: ActorRef;
  sessionId: string | null;
  reportId: string | null;
  reviewId: string | null;
  threadId: string | null;
  commitSha: string | null;
  createdAt: string;
  metadata: JsonObject;
}
