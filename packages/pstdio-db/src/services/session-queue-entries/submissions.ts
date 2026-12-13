import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { AssetReference } from "pstdio-api-contracts";
import type { DbClient } from "../../db/connection.pglite";
import { session_instruction_files, session_queue_entries, session_submissions, sessions } from "../../db/schemas.pg";
import type { OrderedTransaction } from "../extension-storage/ordered-sql";
import { lockRecordOwner } from "../extension-storage/record-changes";
import { readProjectedRevisions } from "../extension-storage/record-point-queries";

export type SubmissionIdentity = { project_id: string; owner_id: string; extension_id: string; key: string };
export type SubmissionAdmission = SubmissionIdentity & {
  fingerprint: string;
  device_id: string;
  instructions?: AssetReference;
  precondition?: { recordId: string; revision: string };
  preconditions?: { recordId: string; revision: string }[];
};
export type SessionInstructionBinding = { extension_id: string; asset: AssetReference };
export const bindSessionInstructions = (tx: OrderedTransaction, sessionId: string, value: SessionInstructionBinding) =>
  tx
    .insert(session_instruction_files)
    .values({ session_id: sessionId, extension_id: value.extension_id, asset: value.asset });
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

const assertSubmissionPrecondition = async (tx: OrderedTransaction, input: SubmissionAdmission) => {
  const guards = [...(input.precondition ? [input.precondition] : []), ...(input.preconditions ?? [])];
  if (!guards.length) return;
  const owner = { workbenchId: input.project_id, extensionId: input.extension_id };
  await lockRecordOwner(tx, owner);
  const records = await readProjectedRevisions(
    tx,
    owner,
    guards.map((guard) => guard.recordId),
  );
  if (records.some((record, index) => !record.exists || record.deleted || record.revision !== guards[index]!.revision))
    throw new SessionSubmissionPreconditionError();
};

const insertSubmission = async (
  tx: OrderedTransaction,
  input: SubmissionAdmission,
  sessionId: string,
  position: number,
) => {
  await assertSubmissionPrecondition(tx, input);
  const { instructions, precondition: _guard, preconditions: _guards, ...scope } = input;
  await tx.insert(session_submissions).values({
    ...scope,
    session_id: sessionId,
    queue_position: position,
    created_at: new Date().toISOString(),
  });
  if (instructions)
    await bindSessionInstructions(tx, sessionId, {
      extension_id: scope.extension_id,
      asset: instructions,
    });
};
export const createSubmissionOperations = (db: DbClient) => ({
  getSessionInstruction: async (sessionId: string) => {
    const [bound] = await db
      .select({
        project_id: sessions.project_id,
        extension_id: session_instruction_files.extension_id,
        asset: session_instruction_files.asset,
      })
      .from(session_instruction_files)
      .innerJoin(sessions, eq(sessions.id, session_instruction_files.session_id))
      .where(eq(session_instruction_files.session_id, sessionId));
    return bound ?? null;
  },
  isSubmission: async (sessionId: string, position: number) =>
    (
      await db
        .select({ position: session_submissions.queue_position })
        .from(session_submissions)
        .where(and(eq(session_submissions.session_id, sessionId), eq(session_submissions.queue_position, position)))
        .limit(1)
    ).length > 0,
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
  pendingSubmissionOutput: async (sessionId: string, position: number) => {
    const [row] = await db
      .select({ status: session_submissions.status })
      .from(session_submissions)
      .where(awaitingOutput(sessionId, position))
      .limit(1);
    if (!row) return undefined;
    return row.status.startsWith("finishing_saved_") ? ("saved" as const) : ("pending" as const);
  },
  finishSubmissionAfterCheckpoint: async (sessionId: string, position: number) => {
    await db
      .update(session_submissions)
      .set({ status: sql`regexp_replace(${session_submissions.status}, '^finishing_(saved_)?', '')` })
      .where(awaitingOutput(sessionId, position));
  },
  markSubmissionCheckpointSaved: async (sessionId: string, position: number) => {
    await db
      .update(session_submissions)
      .set({ status: "finishing_saved_cancelled" })
      .where(
        and(
          eq(session_submissions.session_id, sessionId),
          eq(session_submissions.queue_position, position),
          eq(session_submissions.status, "finishing_cancelled"),
        ),
      );
  },
  failSubmissionWithoutCheckpoint: (sessionId: string, position: number) =>
    db
      .update(session_submissions)
      .set({
        status: sql`CASE WHEN ${session_submissions.exit_cause} = 'user_stop' THEN 'cancelled' ELSE 'failed' END`,
        exit_cause: sql`CASE WHEN ${session_submissions.exit_cause} = 'user_stop' THEN 'user_stop' ELSE 'worker_lost' END`,
      })
      .where(awaitingOutput(sessionId, position)),
  recordSubmissionMessages: async (
    sessionId: string,
    messages: { id: string; role: string; sender?: { requestId?: string } }[],
  ) => {
    const activeStatus = inArray(session_submissions.status, ["running", "awaiting-input", ...pendingOutput]);
    const active = await db
      .select({ position: session_submissions.queue_position })
      .from(session_submissions)
      .where(and(eq(session_submissions.session_id, sessionId), activeStatus));
    if (!active.length) return;
    const correlated = new Map(active.map(({ position }) => [`${sessionId}:${position}`, [] as string[]]));
    let output: string[] | undefined;
    for (const message of messages) {
      if (message.role === "user") {
        output = message.sender?.requestId ? correlated.get(message.sender.requestId) : undefined;
      }
      if (message.role === "assistant") output?.push(message.id);
    }
    for (const { position } of active) {
      const ids = correlated.get(`${sessionId}:${position}`);
      if (!ids?.length) continue;
      await db
        .update(session_submissions)
        .set({ assistant_message_ids: ids })
        .where(
          and(
            eq(session_submissions.session_id, sessionId),
            eq(session_submissions.queue_position, position),
            activeStatus,
          ),
        );
    }
  },
});
export const settleSubmissions = async (
  db: DbClient,
  sessionId: string,
  status: string,
  cause?: string,
  options: { queued?: boolean; outputPending?: "pending" | "saved" } = {},
) => {
  const terminal = ["completed", "failed", "cancelled", "disconnected"].includes(status);
  if (!terminal) return;
  const settledStatus = status === "disconnected" ? "failed" : status;
  const statusPrefix = options.outputPending === "saved" ? "finishing_saved_" : "finishing_";
  await db
    .update(session_submissions)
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
    );
};

export const recordQueuedSubmission = (
  db: OrderedTransaction,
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
