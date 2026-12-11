export interface SessionHistoryHit {
  sessionId: string;
  /** Absent when historical source data cannot prove request correlation. */
  requestId?: string;
  messageId: string;
  role: "user" | "assistant";
  createdAt?: number;
  excerpt: string;
  truncated: boolean;
}
export interface SessionHistoryQuery {
  /** Explicit authorized session IDs, at most 50 per selection. */
  selection: { sessionIds: string[] };
  query?: string;
  /** Inclusive UTC ISO timestamp with zero to three fractional second digits; finer precision is rejected. */
  createdFrom?: string;
  /** Inclusive UTC ISO timestamp with zero to three fractional second digits; finer precision is rejected. */
  createdTo?: string;
  outcome?: "completed" | "failed" | "cancelled";
  /** Default 50; maximum 200. */
  limit?: number;
  /** UTF-8 excerpt bytes, default and maximum 65536. */
  maxBytes?: number;
  cursor?: string;
}
export interface SessionHistoryPage {
  items: SessionHistoryHit[];
  nextCursor: string | null;
  /** Partial coverage must never be presented as complete authoritative recall. */
  coverage: "complete" | "partial" | "unavailable";
  unavailable: {
    sessionId: string;
    code: "checkpoint_unavailable" | "native_history_unavailable" | "oversized_message";
  }[];
  scannedBytes: number;
}
export interface SessionHistoryApi {
  search(input: SessionHistoryQuery): Promise<SessionHistoryPage>;
  /** Bounded source messages after an authenticated continuation or around a source message. */
  read(input: {
    sessionId: string;
    messageId?: string;
    cursor?: string;
    limit?: number;
    maxBytes?: number;
  }): Promise<SessionHistoryPage>;
}
