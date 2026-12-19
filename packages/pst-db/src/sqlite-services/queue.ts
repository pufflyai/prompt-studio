import { and, eq, isNull } from "drizzle-orm";
import { session_queue_entries as queue } from "../db/schemas.sqlite";
import { type CoreClient, now } from "./client";

type CreateEntry = Pick<typeof queue.$inferInsert, "session_id" | "prompt"> &
  Partial<Omit<typeof queue.$inferInsert, "session_id" | "prompt" | "queue_position" | "revision" | "updated_at">>;
type EditEntry = Partial<
  Pick<
    typeof queue.$inferInsert,
    "prompt" | "model" | "request_kind" | "params_json" | "attachments_json" | "question_response_json" | "sender_json"
  >
>;
const pending = () => and(isNull(queue.dispatch_started_at), isNull(queue.steering_delivery_json));

export const createSqliteQueueService = (db: CoreClient) => ({
  get: (position: number) => db.select().from(queue).where(eq(queue.queue_position, position)).get() ?? null,
  create(input: CreateEntry) {
    const stamp = now();
    return db
      .insert(queue)
      .values({ ...input, revision: crypto.randomUUID(), created_at: input.created_at ?? stamp, updated_at: stamp })
      .returning()
      .get()!;
  },
  listPending: (sessionId?: string) =>
    db
      .select()
      .from(queue)
      .where(and(pending(), sessionId ? eq(queue.session_id, sessionId) : undefined))
      .orderBy(queue.queue_position)
      .all(),
  updatePending: (position: number, input: EditEntry, expectedRevision: string) =>
    db
      .update(queue)
      .set({ ...input, revision: crypto.randomUUID(), updated_at: now() })
      .where(and(eq(queue.queue_position, position), pending(), eq(queue.revision, expectedRevision)))
      .returning()
      .get() ?? null,
  markDispatchStarted: (position: number) =>
    db
      .update(queue)
      .set({ dispatch_started_at: now(), updated_at: now() })
      .where(and(eq(queue.queue_position, position), pending()))
      .returning()
      .get() ?? null,
  removePending: (position: number, expectedRevision: string) =>
    db
      .delete(queue)
      .where(and(eq(queue.queue_position, position), pending(), eq(queue.revision, expectedRevision)))
      .returning()
      .get() ?? null,
  complete: (position: number) => db.delete(queue).where(eq(queue.queue_position, position)).returning().get() ?? null,
});
