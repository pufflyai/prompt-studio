import { and, count, eq, inArray } from "drizzle-orm";
import type { SqliteDbClient as DbClient } from "../db/connection.sqlite";
import { session_queue_entries, sessions } from "../db/schemas.sqlite";
import { withHistoryJournal } from "../sqlite-services/history-journal";
import { asyncService } from "./async-service";
import { sessionColumns } from "./local-columns";
import { createSessionImportOperations } from "./session-import";
import { createSessionRead } from "./session-read-local";
import { type SessionStatusGuards, updateSessionStatus } from "./session-status";
import {
  buildRecord,
  type CreateInput,
  type CreateQueuedInput,
  type ListFilters,
  nowTimestamp,
  type QueueExistingInput,
  type SessionStatus,
  type UpdateInput,
  updateSession,
} from "./session-values";
import {
  cancelQueued,
  claimQueuedForDispatch,
  recoverQueuedDispatchClaim,
  requeueAfterTerminal,
} from "./sessions-queue-ops";

const ACTIVE_SESSION_STATUSES = ["in_progress", "awaiting_input"] as const;
export const createLocalSessionOperations = (db: DbClient) => {
  const create = (input: CreateInput) => {
    const record = buildRecord(input);
    const created = db.transaction((tx) => {
      tx.insert(sessions).values(record).run();
      const [row] = tx.select(sessionColumns).from(sessions).where(eq(sessions.id, record.id)).all();
      return row!;
    });
    return created;
  };
  const createQueuedWithEntry = (input: CreateQueuedInput) => {
    const record = buildRecord({ ...input, status: "queued" });
    const timestamp = nowTimestamp();
    const created = db.transaction((tx) => {
      tx.insert(sessions).values(record).run();
      tx.insert(session_queue_entries)
        .values({
          session_id: record.id,
          model: input.last_selected_model ?? null,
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
        .run();
      const [row] = tx.select(sessionColumns).from(sessions).where(eq(sessions.id, record.id)).all();
      return row!;
    });
    return created;
  };
  const queueExistingWithEntry = (input: QueueExistingInput) => {
    const timestamp = nowTimestamp();
    return db.transaction((tx) => {
      const [current] = tx.select(sessionColumns).from(sessions).where(eq(sessions.id, input.id)).all();
      if (
        input.expectedRun &&
        (!current ||
          current.status !== input.expectedRun.status ||
          current.last_request_started !== input.expectedRun.startedAt ||
          current.last_request_ended !== input.expectedRun.endedAt)
      )
        return { session: null, entry: null };
      const [row] = tx
        .update(sessions)
        .set({ status: "queued", updated_at: timestamp })
        .where(eq(sessions.id, input.id))
        .returning(sessionColumns)
        .all();
      const updated = row ?? null;
      if (!updated) return { session: null, entry: null };
      const [entry] = tx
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
        .returning()
        .all();
      return { session: updated, entry: entry ?? null };
    });
  };
  const insertEntryForActive = (input: QueueExistingInput) => {
    return db.transaction((tx) => {
      const [session] = tx.select(sessionColumns).from(sessions).where(eq(sessions.id, input.id)).all();
      if (!session || session.status === "cancelled") return null;
      if (
        input.expectedRun &&
        (session.status !== input.expectedRun.status ||
          session.last_request_started !== input.expectedRun.startedAt ||
          session.last_request_ended !== input.expectedRun.endedAt)
      )
        return null;
      const timestamp = nowTimestamp();
      const [entry] = tx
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
        .returning()
        .all();
      return entry ?? null;
    });
  };
  const get = createSessionRead(db);
  const list = (projectId: string, filters?: ListFilters) => {
    const conditions = [eq(sessions.project_id, projectId)];
    if (!filters?.includeArchived) {
      conditions.push(eq(sessions.archived, false));
    }
    if (filters?.status) {
      conditions.push(eq(sessions.status, filters.status));
    }
    if (filters?.agent) {
      conditions.push(eq(sessions.agent, filters.agent));
    }
    const rows = db
      .select(sessionColumns)
      .from(sessions)
      .where(and(...conditions))
      .orderBy(sessions.created_at)
      .all();
    return rows;
  };
  const update = (id: string, input: UpdateInput) => updateSession(db, id, input);
  const archive = (id: string) => {
    const [updated] = db
      .update(sessions)
      .set({ archived: true, updated_at: nowTimestamp() })
      .where(eq(sessions.id, id))
      .returning(sessionColumns)
      .all();
    return updated ?? null;
  };
  // "Active" means the host believed a harness process was alive, whether it was working or
  // waiting for the person. Capacity accounting and the orphan sweep read the same set.
  const listActive = () => {
    const rows = db
      .select(sessionColumns)
      .from(sessions)
      .where(inArray(sessions.status, ACTIVE_SESSION_STATUSES))
      .all();
    return rows;
  };
  const listByAgentSession = (agent: string, agentSessionId: string) => {
    const rows = db
      .select(sessionColumns)
      .from(sessions)
      .where(
        and(eq(sessions.agent, agent), eq(sessions.agent_session_id, agentSessionId), eq(sessions.archived, false)),
      )
      .orderBy(sessions.created_at)
      .all();
    return rows;
  };
  const countActive = () => {
    const [row] = db
      .select({ value: count() })
      .from(sessions)
      .where(inArray(sessions.status, ACTIVE_SESSION_STATUSES))
      .all();
    return row?.value ?? 0;
  };
  return withHistoryJournal(db, "session", {
    ...createSessionImportOperations(db),
    create,
    createQueuedWithEntry,
    queueExistingWithEntry,
    insertEntryForActive,
    claimQueuedForDispatch: (id: string, queuePosition: number) => claimQueuedForDispatch(db, id, queuePosition),
    recoverQueuedDispatchClaim: (id: string, queuePosition: number, expectedLastRequestStarted: string | null) =>
      recoverQueuedDispatchClaim(db, id, queuePosition, expectedLastRequestStarted),
    requeueAfterTerminal: (id: string) => requeueAfterTerminal(db, id),
    cancelQueued: (id: string) => cancelQueued(db, id),
    get,
    list,
    update,
    updateStatus: (id: string, status: SessionStatus, options?: SessionStatusGuards) =>
      updateSessionStatus(db, id, status, options),
    archive,
    listByStatus: (status: SessionStatus) =>
      db.select(sessionColumns).from(sessions).where(eq(sessions.status, status)).all(),
    listActive,
    listByAgentSession,
    countActive,
  });
};

export const createSqliteSessionLocalService = (db: DbClient) => asyncService(createLocalSessionOperations(db));
