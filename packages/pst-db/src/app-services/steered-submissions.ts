import { and, eq, isNull } from "drizzle-orm";
import { session_queue_entries as queue, session_submissions as receipts, sessions } from "../db/schemas.sqlite";
import type { CoreClient } from "../sqlite-services/client";
import {
  insertSubmission,
  type SubmissionAdmission,
  type SubmissionCheck,
  type SubmissionIdentity,
  submissionWhere,
} from "./submissions";

type Entry = typeof queue.$inferSelect;
type SteeredInput = Pick<Entry, "session_id" | "prompt"> &
  Partial<Pick<Entry, "model" | "attachments_json" | "params_json" | "sender_json">>;
type Delivery = { id: string; runStartedAt: string; requestPosition: number };

export const createSteeredSubmissionOperations = (
  db: CoreClient,
  insert: (input: SteeredInput & { request_kind: string }, delivery: Delivery) => Entry,
  check?: SubmissionCheck,
) => ({
  createSteeredSubmission: (input: SteeredInput, delivery: Delivery, submission: SubmissionAdmission) =>
    db.transaction((tx) => {
      const session = tx
        .select({ started: sessions.last_request_started, status: sessions.status })
        .from(sessions)
        .where(eq(sessions.id, input.session_id))
        .get();
      if (session?.started !== delivery.runStartedAt || !["in_progress", "awaiting_input"].includes(session.status))
        throw new Error("Session run changed before steering");
      const entry = insert({ ...input, request_kind: "follow_up" }, delivery);
      // Live steering shares the active request's correlated output until the provider refuses it.
      insertSubmission(tx, submission, input.session_id, delivery.requestPosition, check, "running");
      return entry;
    }),
  requeueSteeredSubmission: (position: number, deliveryId: string, scope: SubmissionIdentity) =>
    db.transaction((tx) => {
      const entry = tx.select().from(queue).where(eq(queue.queue_position, position)).get();
      const delivery = entry?.steering_delivery_json;
      if (!entry || !delivery || delivery.id !== deliveryId || delivery.requestPosition === undefined) return null;
      const moved = tx
        .update(receipts)
        .set({ queue_position: position, status: "queued", assistant_message_ids: [], exit_cause: null })
        .where(
          and(
            submissionWhere(scope),
            eq(receipts.session_id, entry.session_id),
            eq(receipts.queue_position, delivery.requestPosition),
            isNull(receipts.deleted_at),
          ),
        )
        .returning({ key: receipts.key })
        .get();
      if (!moved) return null;
      return tx
        .update(queue)
        .set({ steering_delivery_json: null, updated_at: new Date().toISOString() })
        .where(eq(queue.queue_position, position))
        .returning()
        .get()!;
    }),
});
