import { and, eq, isNull } from "drizzle-orm";
import type { SqliteDbClient as DbClient } from "../db/connection.sqlite";
import { session_queue_entries, sessions } from "../db/schemas.sqlite";
import { sessionColumns } from "./local-columns";
import type { SessionExitWriter } from "./session-events";
import { nextSessionRunStart } from "./session-run-start";
import { settleSubmissions } from "./submissions";
export type SessionStatusGuards = {
  submissionOutputPending?: "pending" | "saved";
  exitCause?: string;
  expectedLastRequestEnded?: string | null;
  expectedLastRequestStarted?: string | null;
  /** Refuse the write unless the row still holds this status. */
  expectedStatus?: typeof sessions.$inferSelect.status;
};
const matchesGuards = (
  current: Pick<typeof sessions.$inferSelect, "last_request_started" | "last_request_ended" | "status">,
  options: SessionStatusGuards | undefined,
) => {
  if (
    options?.expectedLastRequestStarted !== undefined &&
    current.last_request_started !== options.expectedLastRequestStarted
  )
    return false;
  if (
    options?.expectedLastRequestEnded !== undefined &&
    current.last_request_ended !== options.expectedLastRequestEnded
  )
    return false;
  if (options?.expectedStatus !== undefined && current.status !== options.expectedStatus) return false;
  return true;
};
const isTerminalStatus = (status: typeof sessions.$inferSelect.status) =>
  status === "completed" || status === "failed" || status === "cancelled" || status === "disconnected";
export const updateSessionStatus = (
  db: DbClient,
  id: string,
  status: typeof sessions.$inferSelect.status,
  options?: SessionStatusGuards,
  log?: SessionExitWriter,
) =>
  db.transaction((tx) => {
    const [current] = tx.select(sessionColumns).from(sessions).where(eq(sessions.id, id)).all();
    if (!current) return null;
    if (!matchesGuards(current, options)) return null;
    const terminal = isTerminalStatus(status);
    // A late native exit cannot undo Stop and make preserved follow-ups dispatchable.
    if (current.status === "cancelled" && terminal && status !== "cancelled") return null;
    // Cleanup cannot reinterpret an execution that has already been cancelled. A later explicit stop can claim intent.
    if (current.status === "cancelled" && status === "cancelled" && options?.exitCause !== "user_stop") return current;
    const timestamp = new Date(
      Math.max(Date.now(), Date.parse(current.last_request_ended ?? "") + 1 || 0),
    ).toISOString();
    const [updated] = tx
      .update(sessions)
      .set({
        status,
        updated_at: timestamp,
        ...(status === "in_progress" && {
          last_request_started: nextSessionRunStart(timestamp),
          last_request_ended: null,
        }),
        ...(terminal && { last_request_ended: timestamp }),
      })
      .where(eq(sessions.id, id))
      .returning(sessionColumns)
      .all();
    if (terminal && updated) {
      settleSubmissions(tx, id, status, options?.exitCause, {
        queued: current.status === "queued",
        outputPending: options?.submissionOutputPending,
      });
      log?.(tx, updated, options?.exitCause);
    }
    // Stopping an active run preserves accepted follow-ups for explicit later use.
    // Only terminal work that was still queued relinquishes its undelivered request.
    if (current.status === "queued" && terminal) {
      tx.delete(session_queue_entries)
        .where(and(eq(session_queue_entries.session_id, id), isNull(session_queue_entries.steering_delivery_json)))
        .run();
    }
    return updated;
  });
