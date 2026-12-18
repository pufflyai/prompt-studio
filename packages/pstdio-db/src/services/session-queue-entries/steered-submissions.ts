import { and, eq, ne, sql } from "drizzle-orm";
import type { DbClient } from "../../db/connection.pglite";
import { session_queue_entries, session_submissions } from "../../db/schemas.pg";
import { insertSubmission, type SubmissionAdmission, submissionWhere } from "./submissions";

type QueueEntryRecord = typeof session_queue_entries.$inferSelect;

type SteeredEntryInput = Pick<QueueEntryRecord, "session_id" | "prompt"> &
  Partial<Pick<QueueEntryRecord, "model" | "attachments_json" | "params_json" | "sender_json">>;

/**
 * A submission delivered live joins the active request: its receipt shares that request's
 * position, so it reports the same request, status and reply as the run it joined.
 */
export const createSteeredSubmissionOperations = (db: DbClient) => ({
  createSteeredSubmission: (
    input: SteeredEntryInput,
    delivery: { id: string; runStartedAt: string; requestPosition: number },
    submission: SubmissionAdmission,
  ) =>
    db.transaction(async (tx) => {
      const timestamp = new Date().toISOString();
      const [entry] = await tx
        .insert(session_queue_entries)
        .values({
          session_id: input.session_id,
          model: input.model ?? null,
          revision: crypto.randomUUID(),
          prompt: input.prompt,
          sender_json: input.sender_json ?? null,
          request_kind: "follow_up",
          attachments_json: input.attachments_json ?? null,
          params_json: input.params_json ?? null,
          steering_delivery_json: delivery,
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returning();
      await insertSubmission(tx, submission, input.session_id, delivery.requestPosition, "running");
      return entry!;
    }),
  /** The run refused the input. Keep it as an ordinary queued follow-up with its own receipt. */
  requeueSteeredSubmission: (
    queuePosition: number,
    deliveryId: string,
    submission: Pick<SubmissionAdmission, "project_id" | "owner_id" | "extension_id" | "key">,
  ) =>
    db.transaction(async (tx) => {
      const [entry] = await tx
        .update(session_queue_entries)
        .set({ steering_delivery_json: null, updated_at: new Date().toISOString() })
        .where(
          and(
            eq(session_queue_entries.queue_position, queuePosition),
            sql`${session_queue_entries.steering_delivery_json}->>'id' = ${deliveryId}`,
          ),
        )
        .returning();
      if (!entry) return null;
      // The refusal can arrive after the joined request was cancelled or settled, as when an agent
      // refuses input it had not taken at the end of its turn. The receipt follows the prompt anyway.
      await tx
        .update(session_submissions)
        .set({ queue_position: queuePosition, status: "queued", assistant_message_ids: [], exit_cause: null })
        .where(and(submissionWhere(submission), ne(session_submissions.queue_position, queuePosition)));
      return entry;
    }),
});
