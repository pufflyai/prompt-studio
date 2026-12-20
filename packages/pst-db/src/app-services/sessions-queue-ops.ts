import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { SqliteDbClient as DbClient } from "../db/connection.sqlite";
import { session_queue_entries, session_submissions, sessions } from "../db/schemas.sqlite";
import { sessionColumns } from "./local-columns";
import type { SessionExitWriter } from "./session-events";
import { nextSessionRunStart } from "./session-run-start";
import { settleSubmissions } from "./submissions";

class QueueClaimFailed extends Error {}
const nowTimestamp = () => new Date().toISOString();
const REQUEUEABLE_TERMINAL_STATUSES = ["completed", "failed", "disconnected"] as const;
export const claimQueuedForDispatch = (db: DbClient, id: string, queuePosition: number) => {
  try {
    return db.transaction((tx) => {
      const timestamp = nowTimestamp();
      const [updated] = tx
        .update(sessions)
        .set({
          status: "in_progress",
          last_request_started: nextSessionRunStart(timestamp),
          last_request_ended: null,
          updated_at: timestamp,
        })
        .where(and(eq(sessions.id, id), eq(sessions.status, "queued")))
        .returning(sessionColumns)
        .all();
      if (!updated) return null;
      const [entry] = tx
        .update(session_queue_entries)
        .set({ dispatch_started_at: timestamp, updated_at: timestamp })
        .where(
          and(
            eq(session_queue_entries.queue_position, queuePosition),
            eq(session_queue_entries.session_id, id),
            isNull(session_queue_entries.dispatch_started_at),
            isNull(session_queue_entries.steering_delivery_json),
          ),
        )
        .returning()
        .all();
      if (!entry) throw new QueueClaimFailed();
      tx.update(session_submissions)
        .set({ status: "running" })
        .where(
          and(
            eq(session_submissions.session_id, id),
            eq(session_submissions.queue_position, queuePosition),
            eq(session_submissions.status, "queued"),
          ),
        )
        .run();
      return updated;
    });
  } catch (error) {
    if (error instanceof QueueClaimFailed) return null;
    throw error;
  }
};
export const recoverQueuedDispatchClaim = (
  db: DbClient,
  id: string,
  queuePosition: number,
  expectedLastRequestStarted: string | null,
) => {
  const timestamp = nowTimestamp();
  return db.transaction((tx) => {
    const [session] = tx.select(sessionColumns).from(sessions).where(eq(sessions.id, id)).all();
    if (session?.status !== "in_progress" || session.last_request_started !== expectedLastRequestStarted) return null;
    const [entry] = tx
      .update(session_queue_entries)
      .set({ dispatch_started_at: null, updated_at: timestamp })
      .where(
        and(
          eq(session_queue_entries.queue_position, queuePosition),
          eq(session_queue_entries.session_id, id),
          isNotNull(session_queue_entries.dispatch_started_at),
        ),
      )
      .returning()
      .all();
    if (!entry) return null;
    tx.update(session_submissions)
      .set({ status: "queued" })
      .where(
        and(
          eq(session_submissions.session_id, id),
          eq(session_submissions.queue_position, queuePosition),
          eq(session_submissions.status, "running"),
        ),
      )
      .run();
    const [updated] = tx
      .update(sessions)
      .set({ status: "queued", updated_at: timestamp })
      .where(and(eq(sessions.id, id), eq(sessions.status, "in_progress")))
      .returning(sessionColumns)
      .all();
    return updated ?? null;
  });
};
export const requeueAfterTerminal = (db: DbClient, id: string) => {
  const timestamp = nowTimestamp();
  const [updated] = db
    .update(sessions)
    .set({ status: "queued", last_request_ended: null, updated_at: timestamp })
    .where(and(eq(sessions.id, id), inArray(sessions.status, REQUEUEABLE_TERMINAL_STATUSES)))
    .returning(sessionColumns)
    .all();
  return updated ?? null;
};
export const cancelQueued = (db: DbClient, id: string, log?: SessionExitWriter) => {
  const timestamp = nowTimestamp();
  return db.transaction((tx) => {
    const [updated] = tx
      .update(sessions)
      .set({ status: "cancelled", last_request_ended: timestamp, updated_at: timestamp })
      .where(and(eq(sessions.id, id), eq(sessions.status, "queued")))
      .returning(sessionColumns)
      .all();
    if (!updated) return null;
    settleSubmissions(tx, id, "cancelled", "user_stop", { queued: true });
    log?.(tx, updated, "user_stop");
    tx.delete(session_queue_entries)
      .where(and(eq(session_queue_entries.session_id, id), isNull(session_queue_entries.steering_delivery_json)))
      .run();
    return updated;
  });
};
