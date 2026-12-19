import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { session_queue_entries, session_submissions, sessions } from "../db/schemas.sqlite";
import type { CoreClient } from "../sqlite-services/client";

export type SubmissionCheck = (
  projectId: string,
  ownerId: string,
  guard: { recordId: string; revision: string },
) => boolean;
export type SubmissionIdentity = { project_id: string; owner_id: string; extension_id: string; key: string };
export type SubmissionAdmission = SubmissionIdentity & {
  fingerprint: string;
  device_id: string;
  precondition?: { recordId: string; revision: string };
  preconditions?: { recordId: string; revision: string }[];
};
export const submissionWhere = (scope: SubmissionIdentity) =>
  and(
    eq(session_submissions.project_id, scope.project_id),
    eq(session_submissions.owner_id, scope.owner_id),
    eq(session_submissions.extension_id, scope.extension_id),
    eq(session_submissions.key, scope.key),
  );
const pendingOutput = [
  "finishing_completed",
  "finishing_failed",
  "finishing_cancelled",
  "finishing_saved_completed",
  "finishing_saved_failed",
  "finishing_saved_cancelled",
];
const awaitingOutput = (sessionId: string, position: number) =>
  and(
    eq(session_submissions.session_id, sessionId),
    eq(session_submissions.queue_position, position),
    inArray(session_submissions.status, pendingOutput),
  );
export class SessionSubmissionPreconditionError extends Error {
  constructor() {
    super("The saved state changed before session admission.");
  }
}

export const insertSubmission = (
  tx: CoreClient,
  input: SubmissionAdmission,
  sessionId: string,
  position: number,
  check?: SubmissionCheck,
  status?: "running",
) => {
  const session = tx.select({ projectId: sessions.project_id }).from(sessions).where(eq(sessions.id, sessionId)).get();
  if (session?.projectId !== input.project_id) throw new Error("Session submission project mismatch");
  // No await separates the final owned Records lookup from the app.db commit.
  const guards = [...(input.precondition ? [input.precondition] : []), ...(input.preconditions ?? [])];
  if (guards.some((guard) => check?.(input.project_id, input.extension_id, guard) !== true))
    throw new SessionSubmissionPreconditionError();
  const { precondition: _guard, preconditions: _guards, ...scope } = input;
  tx.insert(session_submissions)
    .values({
      ...scope,
      session_id: sessionId,
      queue_position: position,
      ...(status ? { status } : {}),
      created_at: new Date().toISOString(),
    })
    .run();
};
type SubmissionMessage = { id: string; role: string; sender?: { requestId?: string } };
const correlateMessages = (active: { position: number }[], sessionId: string, messages: SubmissionMessage[]) => {
  const correlated = new Map(active.map(({ position }) => [`${sessionId}:${position}`, [] as string[]]));
  let output: string[] | undefined;
  for (const message of messages) {
    if (message.role === "user") {
      output = message.sender?.requestId ? correlated.get(message.sender.requestId) : undefined;
    }
    if (message.role === "assistant") output?.push(message.id);
  }
  return correlated;
};
export const createSubmissionOperations = (db: CoreClient) => ({
  isSubmission: (sessionId: string, position: number) =>
    db
      .select({ position: session_submissions.queue_position })
      .from(session_submissions)
      .where(and(eq(session_submissions.session_id, sessionId), eq(session_submissions.queue_position, position)))
      .limit(1)
      .all().length > 0,
  getSubmission: (scope: SubmissionIdentity) => {
    // Live session receipts never expire. Deleted-session keys retain only metadata for 90 days.
    db.delete(session_submissions)
      .where(
        and(
          eq(session_submissions.project_id, scope.project_id),
          eq(session_submissions.owner_id, scope.owner_id),
          eq(session_submissions.extension_id, scope.extension_id),
          lt(session_submissions.deleted_at, new Date(Date.now() - 90 * 86400000).toISOString()),
        ),
      )
      .run();
    const row = db.select().from(session_submissions).where(submissionWhere(scope)).get();
    return row ?? null;
  },
  pendingSubmissionOutput: (sessionId: string, position: number) => {
    const row = db
      .select({ status: session_submissions.status })
      .from(session_submissions)
      .where(awaitingOutput(sessionId, position))
      .get();
    if (!row) return undefined;
    return row.status.startsWith("finishing_saved_") ? ("saved" as const) : ("pending" as const);
  },
  finishSubmissionAfterCheckpoint: (sessionId: string, position: number) => {
    db.update(session_submissions)
      .set({ status: sql`replace(replace(${session_submissions.status}, 'finishing_saved_', ''), 'finishing_', '')` })
      .where(awaitingOutput(sessionId, position))
      .run();
  },
  markSubmissionCheckpointSaved: (sessionId: string, position: number) => {
    db.update(session_submissions)
      .set({ status: "finishing_saved_cancelled" })
      .where(
        and(
          eq(session_submissions.session_id, sessionId),
          eq(session_submissions.queue_position, position),
          eq(session_submissions.status, "finishing_cancelled"),
        ),
      )
      .run();
  },
  failSubmissionWithoutCheckpoint: (sessionId: string, position: number) =>
    db
      .update(session_submissions)
      .set({
        status: sql`CASE WHEN ${session_submissions.exit_cause} = 'user_stop' THEN 'cancelled' ELSE 'failed' END`,
        exit_cause: sql`CASE WHEN ${session_submissions.exit_cause} = 'user_stop' THEN 'user_stop' ELSE 'worker_lost' END`,
      })
      .where(awaitingOutput(sessionId, position))
      .run(),
  recordSubmissionMessages: (sessionId: string, messages: SubmissionMessage[]) =>
    db.transaction((tx) => {
      const activeStatus = inArray(session_submissions.status, ["running", "awaiting-input", ...pendingOutput]);
      const active = tx
        .selectDistinct({ position: session_submissions.queue_position })
        .from(session_submissions)
        .where(and(eq(session_submissions.session_id, sessionId), activeStatus, isNull(session_submissions.deleted_at)))
        .all();
      if (!active.length) return;
      const correlated = correlateMessages(active, sessionId, messages);
      for (const { position } of active) {
        const ids = correlated.get(`${sessionId}:${position}`);
        if (!ids?.length) continue;
        tx.update(session_submissions)
          .set({ assistant_message_ids: ids })
          .where(
            and(
              eq(session_submissions.session_id, sessionId),
              eq(session_submissions.queue_position, position),
              activeStatus,
              isNull(session_submissions.deleted_at),
            ),
          )
          .run();
      }
    }),
});
export const settleSubmissions = (
  db: CoreClient,
  sessionId: string,
  status: string,
  cause?: string,
  options: { queued?: boolean; outputPending?: "pending" | "saved" } = {},
) => {
  const terminal = ["completed", "failed", "cancelled", "disconnected"].includes(status);
  if (!terminal) return;
  const settledStatus = status === "disconnected" ? "failed" : status;
  const statusPrefix = options.outputPending === "saved" ? "finishing_saved_" : "finishing_";
  db.update(session_submissions)
    .set({
      status: options.outputPending ? `${statusPrefix}${settledStatus}` : settledStatus,
      exit_cause:
        cause ??
        { completed: "completed", failed: "failed", cancelled: "user_stop", disconnected: "worker_lost" }[status] ??
        "unknown",
    })
    .where(
      and(
        eq(session_submissions.session_id, sessionId),
        inArray(
          session_submissions.status,
          options.queued ? ["queued", "running", "awaiting-input"] : ["running", "awaiting-input"],
        ),
      ),
    )
    .run();
};

export const removePendingEntry = (db: CoreClient, position: number, expectedRevision?: string) =>
  db.transaction((tx) => {
    const removed = tx
      .delete(session_queue_entries)
      .where(
        and(
          eq(session_queue_entries.queue_position, position),
          isNull(session_queue_entries.dispatch_started_at),
          isNull(session_queue_entries.steering_delivery_json),
          expectedRevision ? eq(session_queue_entries.revision, expectedRevision) : undefined,
        ),
      )
      .returning({ sessionId: session_queue_entries.session_id })
      .all();
    if (removed.length)
      tx.update(session_submissions)
        .set({ status: "cancelled", exit_cause: "user_stop" })
        .where(
          and(
            eq(session_submissions.session_id, removed[0]!.sessionId),
            eq(session_submissions.queue_position, position),
            eq(session_submissions.status, "queued"),
          ),
        )
        .run();
    return removed.length > 0;
  });
