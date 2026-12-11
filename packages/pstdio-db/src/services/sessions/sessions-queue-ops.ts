import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { HarnessParams } from "pstdio-api-contracts";
import type { DbClient } from "../../db/connection.pglite";
import { session_queue_entries, session_submissions, sessions } from "../../db/schemas.pg";
import { sessionColumns } from "../legacy-resource-links";
import {
  recordQueuedSubmission,
  type SubmissionAdmission,
  settleSubmissions,
} from "../session-queue-entries/submissions";
import { insertSessionExit } from "./session-exit";
import { nextSessionRunStart } from "./session-run-start";

class QueueClaimFailed extends Error {}

const nowTimestamp = () => new Date().toISOString();

const REQUEUEABLE_TERMINAL_STATUSES = ["completed", "failed", "disconnected"] as const;

export type QueueExistingInput = {
  submission?: SubmissionAdmission;
  sessionParams?: HarnessParams;
  expectedRun?: { status: string; startedAt: string | null; endedAt: string | null };
  model?: string | null;
  id: string;
  prompt: string;
  request_kind: string;
  sender_json?: typeof session_queue_entries.$inferInsert.sender_json;
  question_response_json?: unknown;
  attachments_json?: Array<{ file_id: string }>;
  params_json?: HarnessParams;
};

export const queueExistingWithEntry = async (db: DbClient, input: QueueExistingInput) => {
  const timestamp = nowTimestamp();

  return db.transaction(async (tx) => {
    const [current] = await tx.select(sessionColumns).from(sessions).where(eq(sessions.id, input.id)).for("update");
    if (
      input.expectedRun &&
      (!current ||
        current.status !== input.expectedRun.status ||
        current.last_request_started !== input.expectedRun.startedAt ||
        current.last_request_ended !== input.expectedRun.endedAt)
    )
      return { session: null, entry: null };
    const [row] = await tx
      .update(sessions)
      .set({ status: "queued", updated_at: timestamp, params_json: input.sessionParams })
      .where(eq(sessions.id, input.id))
      .returning(sessionColumns);
    const updated = row ?? null;

    if (!updated) return { session: null, entry: null };

    const [entry] = await tx
      .insert(session_queue_entries)
      .values({
        session_id: input.id,
        model: input.model ?? null,
        revision: crypto.randomUUID(),
        prompt: input.prompt,
        request_kind: input.request_kind,
        sender_json: input.sender_json ?? null,
        question_response_json: input.question_response_json ?? null,
        attachments_json: input.attachments_json ?? null,
        params_json: input.params_json ?? null,
        dispatch_started_at: null,
        created_at: timestamp,
        updated_at: timestamp,
      })
      .returning();

    await recordQueuedSubmission(tx, input, input.id, entry);
    return { session: updated, entry: entry ?? null };
  });
};

export const insertEntryForActive = async (db: DbClient, input: QueueExistingInput) => {
  return db.transaction(async (tx) => {
    const [session] = await tx.select(sessionColumns).from(sessions).where(eq(sessions.id, input.id)).for("update");
    if (!session || session.status === "cancelled") return null;
    if (
      input.expectedRun &&
      (session.status !== input.expectedRun.status ||
        session.last_request_started !== input.expectedRun.startedAt ||
        session.last_request_ended !== input.expectedRun.endedAt)
    )
      return null;
    const timestamp = nowTimestamp();
    const [entry] = await tx
      .insert(session_queue_entries)
      .values({
        session_id: input.id,
        model: input.model ?? null,
        revision: crypto.randomUUID(),
        prompt: input.prompt,
        request_kind: input.request_kind,
        sender_json: input.sender_json ?? null,
        question_response_json: input.question_response_json ?? null,
        attachments_json: input.attachments_json ?? null,
        params_json: input.params_json ?? null,
        dispatch_started_at: null,
        created_at: timestamp,
        updated_at: timestamp,
      })
      .returning();

    await recordQueuedSubmission(tx, input, input.id, entry);
    if (input.sessionParams) {
      await tx
        .update(sessions)
        .set({ params_json: input.sessionParams, updated_at: timestamp })
        .where(eq(sessions.id, input.id));
    }
    return entry ?? null;
  });
};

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
    await settleSubmissions(tx, id, "cancelled", "user_stop", true);

    await tx
      .delete(session_queue_entries)
      .where(and(eq(session_queue_entries.session_id, id), isNull(session_queue_entries.steering_delivery_json)));
    return updated;
  });
};
