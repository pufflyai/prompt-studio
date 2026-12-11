import { and, eq, inArray, isNull, lt } from "drizzle-orm";
import type { DbClient } from "../../db/connection.pglite";
import { session_queue_entries, session_submissions } from "../../db/schemas.pg";

export type SubmissionIdentity = { project_id: string; owner_id: string; extension_id: string; key: string };
export type SubmissionAdmission = SubmissionIdentity & { fingerprint: string; device_id: string };
export const submissionWhere = (scope: SubmissionIdentity) =>
  and(
    eq(session_submissions.project_id, scope.project_id),
    eq(session_submissions.owner_id, scope.owner_id),
    eq(session_submissions.extension_id, scope.extension_id),
    eq(session_submissions.key, scope.key),
  );
export const insertSubmission = (db: DbClient, input: SubmissionAdmission, sessionId: string, position: number) =>
  db
    .insert(session_submissions)
    .values({ ...input, session_id: sessionId, queue_position: position, created_at: new Date().toISOString() });
export const createSubmissionOperations = (db: DbClient) => ({
  isSubmission: async (sessionId: string, position: number) =>
    (
      await db
        .select({ position: session_submissions.queue_position })
        .from(session_submissions)
        .where(and(eq(session_submissions.session_id, sessionId), eq(session_submissions.queue_position, position)))
        .limit(1)
    ).length > 0,
  getSubmissionByRequest: async (scope: Omit<SubmissionIdentity, "key">, sessionId: string, position: number) => {
    const [row] = await db
      .select()
      .from(session_submissions)
      .where(
        and(
          eq(session_submissions.project_id, scope.project_id),
          eq(session_submissions.owner_id, scope.owner_id),
          eq(session_submissions.extension_id, scope.extension_id),
          eq(session_submissions.session_id, sessionId),
          eq(session_submissions.queue_position, position),
        ),
      )
      .limit(1);
    return row ?? null;
  },
  getSubmission: async (scope: SubmissionIdentity) => {
    // Live session receipts never expire. Deleted-session keys retain only metadata for 90 days.
    await db
      .delete(session_submissions)
      .where(
        and(
          eq(session_submissions.project_id, scope.project_id),
          eq(session_submissions.owner_id, scope.owner_id),
          eq(session_submissions.extension_id, scope.extension_id),
          lt(session_submissions.deleted_at, new Date(Date.now() - 90 * 86400000).toISOString()),
        ),
      );
    const [row] = await db.select().from(session_submissions).where(submissionWhere(scope));
    return row ?? null;
  },
  recordSubmissionMessages: async (
    sessionId: string,
    messages: { id: string; role: string; sender?: { requestId?: string } }[],
  ) => {
    const correlated = new Map<number, string[]>();
    let position: number | undefined;
    for (const message of messages) {
      if (message.role === "user") {
        const prefix = `${sessionId}:`;
        position = message.sender?.requestId?.startsWith(prefix)
          ? Number(message.sender.requestId.slice(prefix.length))
          : undefined;
      }
      if (position !== undefined && Number.isSafeInteger(position) && message.role === "assistant") {
        const ids = correlated.get(position) ?? [];
        ids.push(message.id);
        correlated.set(position, ids);
      }
    }
    for (const [position, ids] of correlated)
      await db
        .update(session_submissions)
        .set({ assistant_message_ids: ids })
        .where(and(eq(session_submissions.session_id, sessionId), eq(session_submissions.queue_position, position)));
  },
});
export const settleSubmissions = async (
  db: DbClient,
  sessionId: string,
  status: string,
  cause?: string,
  queued = false,
) => {
  const terminal = ["completed", "failed", "cancelled", "disconnected"].includes(status);
  if (!terminal) return;
  await db
    .update(session_submissions)
    .set({
      status: status === "disconnected" ? "failed" : status,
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
          queued ? ["queued", "running", "awaiting-input"] : ["running", "awaiting-input"],
        ),
      ),
    );
};

export const recordQueuedSubmission = (
  db: DbClient,
  input: { submission?: SubmissionAdmission },
  sessionId: string,
  entry?: { queue_position: number },
) => (input.submission && entry ? insertSubmission(db, input.submission, sessionId, entry.queue_position) : undefined);
export const removePendingEntry = (db: DbClient, position: number, expectedRevision?: string) =>
  db.transaction(async (tx) => {
    const removed = await tx
      .delete(session_queue_entries)
      .where(
        and(
          eq(session_queue_entries.queue_position, position),
          isNull(session_queue_entries.dispatch_started_at),
          isNull(session_queue_entries.steering_delivery_json),
          expectedRevision ? eq(session_queue_entries.revision, expectedRevision) : undefined,
        ),
      )
      .returning({ sessionId: session_queue_entries.session_id });
    if (removed.length)
      await tx
        .update(session_submissions)
        .set({ status: "cancelled", exit_cause: "user_stop" })
        .where(
          and(
            eq(session_submissions.session_id, removed[0]!.sessionId),
            eq(session_submissions.queue_position, position),
            eq(session_submissions.status, "queued"),
          ),
        );
    return removed.length > 0;
  });
