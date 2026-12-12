import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { DbClient } from "../../db/connection.pglite";
import { session_queue_entries, session_submissions, sessions } from "../../db/schemas.pg";
import { sessionColumns } from "../legacy-resource-links";
import { settleSubmissions } from "../session-queue-entries/submissions";
import { insertSessionExit } from "./session-exit";
import { nextSessionRunStart } from "./session-run-start";

class QueueClaimFailed extends Error {}

const nowTimestamp = () => new Date().toISOString();

const REQUEUEABLE_TERMINAL_STATUSES = ["completed", "failed", "disconnected"] as const;

export const claimQueuedForDispatch = async (db: DbClient, id: string, queuePosition: number) => {
  try {
    return await db.transaction(async (tx) => {
      const timestamp = nowTimestamp();
      const [updated] = await tx
        .update(sessions)
        .set({
          status: "in_progress",
          last_request_started: nextSessionRunStart(timestamp),
          last_request_ended: null,
          updated_at: timestamp,
        })
        .where(and(eq(sessions.id, id), eq(sessions.status, "queued")))
        .returning(sessionColumns);

      if (!updated) return null;

      const [entry] = await tx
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
        .returning();

      if (!entry) throw new QueueClaimFailed();
      await tx
        .update(session_submissions)
        .set({ status: "running" })
        .where(and(eq(session_submissions.session_id, id), eq(session_submissions.queue_position, queuePosition)));

      return updated;
    });
  } catch (error) {
    if (error instanceof QueueClaimFailed) return null;
    throw error;
  }
};

export const recoverQueuedDispatchClaim = async (
  db: DbClient,
  id: string,
  queuePosition: number,
  expectedLastRequestStarted: string | null,
) => {
  const timestamp = nowTimestamp();

  return db.transaction(async (tx) => {
    const [session] = await tx.select(sessionColumns).from(sessions).where(eq(sessions.id, id)).for("update");
    if (session?.status !== "in_progress" || session.last_request_started !== expectedLastRequestStarted) return null;
    const [entry] = await tx
      .update(session_queue_entries)
      .set({ dispatch_started_at: null, updated_at: timestamp })
      .where(
        and(
          eq(session_queue_entries.queue_position, queuePosition),
          eq(session_queue_entries.session_id, id),
          isNotNull(session_queue_entries.dispatch_started_at),
        ),
      )
      .returning();

    if (!entry) return null;
    await tx
      .update(session_submissions)
      .set({ status: "queued" })
      .where(
        and(
          eq(session_submissions.session_id, id),
          eq(session_submissions.queue_position, queuePosition),
          eq(session_submissions.status, "running"),
        ),
      );

    const [updated] = await tx
      .update(sessions)
      .set({ status: "queued", updated_at: timestamp })
      .where(and(eq(sessions.id, id), eq(sessions.status, "in_progress")))
      .returning(sessionColumns);

    return updated ?? null;
  });
};

export const requeueAfterTerminal = async (db: DbClient, id: string) => {
  const timestamp = nowTimestamp();

  const [updated] = await db
    .update(sessions)
    .set({ status: "queued", last_request_ended: null, updated_at: timestamp })
    .where(and(eq(sessions.id, id), inArray(sessions.status, REQUEUEABLE_TERMINAL_STATUSES)))
    .returning(sessionColumns);

  return updated ?? null;
};

export const cancelQueued = async (db: DbClient, id: string) => {
  const timestamp = nowTimestamp();

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(sessions)
      .set({ status: "cancelled", last_request_ended: timestamp, updated_at: timestamp })
      .where(and(eq(sessions.id, id), eq(sessions.status, "queued")))
      .returning(sessionColumns);

    if (!updated) return null;
    await insertSessionExit(tx, updated, "user_stop");
    await settleSubmissions(tx, id, "cancelled", "user_stop", { queued: true });

    await tx
      .delete(session_queue_entries)
      .where(and(eq(session_queue_entries.session_id, id), isNull(session_queue_entries.steering_delivery_json)));
    return updated;
  });
};
