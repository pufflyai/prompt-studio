import type { NavigationTarget } from "@pstdio/sdk/extensions";

export const reviewReasons = ["visual", "architecture", "database", "large", "benchmark"] as const;
export type ReviewReason = (typeof reviewReasons)[number];

export interface Evidence {
  pr: number;
  title: string;
  description: string;
  source: string;
  images: { label: string; hash: string }[];
  // Why a person must approve this PR. Entries without reasons are visual reviews.
  reasons?: ReviewReason[];
  // Markdown that explains the change when screenshots cannot.
  brief?: string;
}

export interface RequestQuestion {
  id: string;
  label: string;
  required: boolean;
  input: { kind: "text" } | { kind: "single-choice" | "multiple-choice"; options: { id: string; label: string }[] };
}

export type RequestResponse = { confirmed: true } | { answers: Record<string, string | string[]> };

/** An open Planner review request. Planner owns it and stores the answer. */
export interface TicketRequest {
  id: string;
  title: string;
  instructions: string;
  requestedAt: string;
  request: { kind: "task" } | { kind: "decision"; questions: RequestQuestion[] };
  ticket: { id: string; label: string; title: string; target?: NavigationTarget };
}

export type FeedbackStatus = "rejected" | "changes-requested";
export type Decision = { status: "approved" | "implemented" } | { status: FeedbackStatus; comment: string };
export const commentLimit = 2000;
export const briefLimit = 20_000;
// Ten decisions, even with fully escaped comments, fit within one 256 KiB record.
export const historyLimit = 10;

export interface Review extends Evidence {
  previewExpiresAt?: string;
  fingerprint: string;
  revision: string;
  decision: Decision | null;
  activity: ReviewEvent[];
}

export interface ScreenshotProps {
  hash: string;
  label: string;
  onExpand?: () => void;
  onReady: (hash: string) => void;
}

export type ReviewEvent = {
  source: string;
  at?: string;
} & (
  | { kind: "submitted" | "updated"; changes?: string }
  | { kind: "approved" | "implemented" }
  | { kind: FeedbackStatus; comment: string }
);

export const decisionEvent = (decision: Decision, source: string, at?: string) => {
  if ("comment" in decision) return { kind: decision.status, comment: decision.comment, source, at };
  return { kind: decision.status, source, at };
};
