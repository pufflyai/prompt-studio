import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { SqliteDbClient as DbClient } from "../db/connection.sqlite";
import { session_queue_entries } from "../db/schemas.sqlite";
import { withHistoryJournal } from "../sqlite-services/history-journal";
import { asyncService } from "./async-service";
import { combinePending } from "./combine-pending";
import { setDispatchSenderBoundary } from "./dispatch-senders";
import { movePending } from "./move-pending";
import { createSteeredSubmissionOperations } from "./steered-submissions";
import { createSteeringDeliveryOperations } from "./steering-deliveries";
import { createSubmissionOperations, removePendingEntry, type SubmissionCheck } from "./submissions";
import { swapPending } from "./swap-pending";

type QueueEntryRecord = typeof session_queue_entries.$inferSelect;
type CreateInput = Pick<QueueEntryRecord, "session_id" | "prompt" | "request_kind"> &
  Partial<
    Pick<
      QueueEntryRecord,
      | "model"
      | "attachments_json"
      | "question_response_json"
      | "params_json"
      | "created_at"
      | "dispatch_started_at"
      | "sender_json"
    >
  >;
export type UpdateInput = Partial<
  Pick<
    QueueEntryRecord,
    | "prompt"
    | "request_kind"
    | "model"
    | "attachments_json"
    | "question_response_json"
    | "params_json"
    | "created_at"
    | "sender_json"
  >
>;
const nowTimestamp = () => new Date().toISOString();
export const createSessionQueueEntriesDBService = (db: DbClient, check?: SubmissionCheck) => {
  const hasEntries = (sessionId: string) => {
    const entries = db
      .select({ position: session_queue_entries.queue_position })
      .from(session_queue_entries)
      .where(eq(session_queue_entries.session_id, sessionId))
      .limit(1)
      .all();
    return entries.length > 0;
  };
  const hasAttachment = (fileId: string) =>
    Boolean(
      db
        .select({ position: session_queue_entries.queue_position })
        .from(session_queue_entries)
        .where(sql`EXISTS (SELECT 1 FROM json_each(${session_queue_entries.attachments_json}) AS attachment
      WHERE json_extract(attachment.value, '$.file_id') = ${fileId})`)
        .limit(1)
        .get(),
    );
  const get = (queuePosition: number) => {
    const [entry] = db
      .select()
      .from(session_queue_entries)
      .where(eq(session_queue_entries.queue_position, queuePosition))
      .all();
    return entry ?? null;
  };
  const insert = (
    input: CreateInput,
    delivery?: {
      id: string;
      runStartedAt: string;
    },
  ) => {
    const timestamp = input.created_at ?? nowTimestamp();
    const [created] = db
      .insert(session_queue_entries)
      .values({
        session_id: input.session_id,
        model: input.model ?? null,
        revision: crypto.randomUUID(),
        prompt: input.prompt,
        sender_json: input.sender_json ?? null,
        request_kind: input.request_kind,
        question_response_json: input.question_response_json ?? null,
        attachments_json: input.attachments_json ?? null,
        params_json: input.params_json ?? null,
        dispatch_started_at: input.dispatch_started_at ?? null,
        steering_delivery_json: delivery ?? null,
        created_at: timestamp,
        updated_at: timestamp,
      })
      .returning()
      .all();
    return created;
  };
  const create = (input: CreateInput) => insert(input);
  const createSteeringDelivery = (
    input: Omit<CreateInput, "dispatch_started_at">,
    delivery: {
      id: string;
      runStartedAt: string;
    },
  ) => insert(input, delivery);
  const createDispatchStarted = (input: Omit<CreateInput, "dispatch_started_at">) => {
    const timestamp = nowTimestamp();
    return create({ ...input, created_at: input.created_at ?? timestamp, dispatch_started_at: timestamp });
  };
  const pending = (sessionId?: string) =>
    and(
      isNull(session_queue_entries.dispatch_started_at),
      isNull(session_queue_entries.steering_delivery_json),
      sessionId === undefined ? undefined : eq(session_queue_entries.session_id, sessionId),
    );
  const listPending = (sessionId?: string) =>
    db
      .select()
      .from(session_queue_entries)
      .where(pending(sessionId))
      .orderBy(session_queue_entries.queue_position)
      .all();
  const listPendingPositions = (sessionId?: string) =>
    db
      .select({ session_id: session_queue_entries.session_id, queue_position: session_queue_entries.queue_position })
      .from(session_queue_entries)
      .where(pending(sessionId))
      .orderBy(session_queue_entries.queue_position)
      .all();
  const listUndispatchedBySession = (sessionId: string) =>
    db
      .select()
      .from(session_queue_entries)
      .where(and(eq(session_queue_entries.session_id, sessionId), isNull(session_queue_entries.dispatch_started_at)))
      .orderBy(session_queue_entries.queue_position)
      .all();
  /** Every queued request not yet dispatched, in queue order. */
  const listUndispatched = () =>
    db
      .select()
      .from(session_queue_entries)
      .where(isNull(session_queue_entries.dispatch_started_at))
      .orderBy(session_queue_entries.queue_position)
      .all();
  const listDispatchStarted = () => {
    return db.select().from(session_queue_entries).where(isNotNull(session_queue_entries.dispatch_started_at)).all();
  };
  const markDispatchStarted = (queuePosition: number) => {
    const timestamp = nowTimestamp();
    const [updated] = db
      .update(session_queue_entries)
      .set({ dispatch_started_at: timestamp, updated_at: timestamp })
      .where(
        and(
          eq(session_queue_entries.queue_position, queuePosition),
          isNull(session_queue_entries.dispatch_started_at),
          isNull(session_queue_entries.steering_delivery_json),
        ),
      )
      .returning()
      .all();
    return updated ?? null;
  };
  const updatePending = (queuePosition: number, input: UpdateInput, expectedRevision?: string) => {
    const [updated] = db
      .update(session_queue_entries)
      .set({ ...input, revision: crypto.randomUUID(), updated_at: nowTimestamp() })
      .where(
        and(
          eq(session_queue_entries.queue_position, queuePosition),
          isNull(session_queue_entries.dispatch_started_at),
          isNull(session_queue_entries.steering_delivery_json),
          expectedRevision ? eq(session_queue_entries.revision, expectedRevision) : undefined,
        ),
      )
      .returning()
      .all();
    return updated ?? null;
  };

  const remove = (queuePosition: number) => {
    db.delete(session_queue_entries).where(eq(session_queue_entries.queue_position, queuePosition)).run();
  };
  const removePending = (position: number, expectedRevision?: string) =>
    removePendingEntry(db, position, expectedRevision);
  const removeBySession = (sessionId: string) => {
    db.delete(session_queue_entries).where(eq(session_queue_entries.session_id, sessionId)).run();
  };
  return asyncService({
    ...createSubmissionOperations(db),
    ...withHistoryJournal(db, "queue", {
      setDispatchSenderBoundary: (position: number, afterTurn: number, runStartedAt: string) =>
        setDispatchSenderBoundary(db, position, afterTurn, runStartedAt),
      hasEntries,
      hasAttachment,
      get,
      movePending: (input: Parameters<typeof movePending>[1]) => movePending(db, input),
      ...createSteeringDeliveryOperations(db),
      ...createSteeredSubmissionOperations(db, insert, check),
      combinePending: (input: Parameters<typeof combinePending>[1]) => combinePending(db, input),
      create,
      createSteeringDelivery,
      createDispatchStarted,
      listPending,
      listPendingPositions,
      listPendingBySession: (id: string) => listPending(id),
      listUndispatchedBySession,
      listUndispatched,
      listDispatchStarted,
      markDispatchStarted,
      updatePending,
      swapPending: (firstPosition: number, firstInput: UpdateInput, secondPosition: number, secondInput: UpdateInput) =>
        swapPending(db, firstPosition, firstInput, secondPosition, secondInput),
      remove,
      removePending,
      removeBySession,
    }),
  });
};
