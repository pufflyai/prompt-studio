import { and, count, eq, inArray } from "drizzle-orm";
import type { SessionStatus } from "pstdio-api-contracts";
import type { ResourceAnchor } from "pstdio-api-contracts/extension-kernel";
import type { DbClient } from "../../db/connection.pglite";
import { session_queue_entries, sessions } from "../../db/schemas.pg";
import { lockStorageProject } from "../extension-storage/native-record-projection";
import type { OrderedTransaction } from "../extension-storage/ordered-sql";
import { createLegacyAnchorMutations, sessionColumns, writeLegacyResourceLinks } from "../legacy-resource-links";
import {
  bindSessionInstructions,
  recordQueuedSubmission,
  type SessionInstructionBinding,
  type SubmissionAdmission,
} from "../session-queue-entries/submissions";
import { createSessionImportOperations } from "./session-import";
import { createSessionQuery } from "./session-query";
import { createSessionRead } from "./session-read";
import { removeSession } from "./session-removal";
import { type SessionStatusGuards, updateSessionStatus } from "./session-status";
import {
  cancelQueued,
  claimQueuedForDispatch,
  recoverQueuedDispatchClaim,
  requeueAfterTerminal,
} from "./sessions-queue-ops";

type SessionRecord = Omit<typeof sessions.$inferSelect, "workspace_id">;
type HarnessParamsJson = Record<string, string | boolean>;
const ACTIVE_SESSION_STATUSES = ["in_progress", "awaiting_input"] as const satisfies SessionStatus[];

type CreateInput = {
  id?: string;
  project_id: string;
  title: string;
  agent: string;
  last_selected_model?: string;
  original_session_id?: string;
  cwd?: string;
  params_json?: HarnessParamsJson;
  anchors?: ResourceAnchor[];
  status?: SessionStatus;
  instructionBinding?: SessionInstructionBinding;
};

type CreateQueuedInput = Omit<CreateInput, "status"> & {
  submission?: SubmissionAdmission;
  submissionWorkspaceId?: string;
  prompt: string;
  request_kind: string;
  sender_json?: typeof session_queue_entries.$inferInsert.sender_json;
  question_response_json?: unknown;
  attachments_json?: Array<{ file_id: string }>;
};

type QueueExistingInput = {
  submission?: SubmissionAdmission;
  expectedRun?: { status: string; startedAt: string | null; endedAt: string | null };
  selection?: Pick<UpdateInput, "last_selected_model" | "params_json">;
  model?: string | null;
  id: string;
  prompt: string;
  request_kind: string;
  sender_json?: typeof session_queue_entries.$inferInsert.sender_json;
  question_response_json?: unknown;
  attachments_json?: Array<{ file_id: string }>;
  params_json?: HarnessParamsJson;
};

type ListFilters = {
  status?: SessionStatus;
  agent?: string;
  includeArchived?: boolean;
};

type UpdateInput = Partial<
  Pick<
    SessionRecord,
    | "title"
    | "agent"
    | "last_selected_model"
    | "agent_session_id"
    | "last_request_started"
    | "last_request_ended"
    | "session_file_id"
    | "cwd"
    | "usage_json"
    | "params_json"
  >
> & { contentEvent?: { kind: "reply"; id: string; textDigest: string } | { kind: "input"; id: string } };

const nowTimestamp = () => new Date().toISOString();

const insertFollowUpEntry = async (tx: OrderedTransaction, input: QueueExistingInput, timestamp: string) => {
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
  return entry;
};

const buildRecord = (input: CreateInput) => {
  const timestamp = nowTimestamp();

  const record: SessionRecord = {
    id: input.id ?? crypto.randomUUID(),
    project_id: input.project_id,
    title: input.title,
    status: input.status ?? "in_progress",
    archived: false,
    last_request_started: input.status === "completed" || input.status === "queued" ? null : timestamp,
    last_request_ended: null,
    agent: input.agent,
    last_selected_model: input.last_selected_model ?? null,
    agent_session_id: null,
    session_file_id: null,
    usage_json: null,
    change_positions: null,
    original_session_id: input.original_session_id ?? null,
    cwd: input.cwd ?? null,
    params_json: input.params_json ?? null,
    created_at: timestamp,
    updated_at: timestamp,
  };

  return record;
};

const updateSession = async (db: DbClient, id: string, input: UpdateInput) => {
  const { contentEvent, ...fields } = input;
  if (contentEvent) {
    return db.transaction(async (tx) => {
      const [current] = await tx
        .select({ positions: sessions.change_positions })
        .from(sessions)
        .where(eq(sessions.id, id))
        .for("update");
      if (!current) return null;
      const previous = current.positions ?? {};
      const positions =
        previous[contentEvent.kind]?.id === contentEvent.id &&
        (contentEvent.kind !== "reply" || previous.reply?.textDigest === contentEvent.textDigest)
          ? previous
          : {
              ...previous,
              [contentEvent.kind]: {
                id: contentEvent.id,
                ...(contentEvent.kind === "reply" && { textDigest: contentEvent.textDigest }),
                position: 1 + Math.max(previous.reply?.position ?? 0, previous.input?.position ?? 0),
              },
            };
      const [row] = await tx
        .update(sessions)
        .set({ ...fields, change_positions: positions, updated_at: nowTimestamp() })
        .where(eq(sessions.id, id))
        .returning(sessionColumns);
      return row!;
    });
  }
  const [updated] = await db
    .update(sessions)
    .set({ ...fields, updated_at: nowTimestamp() })
    .where(eq(sessions.id, id))
    .returning(sessionColumns);
  return updated ?? null;
};

const listSessions = async (db: DbClient, projectId: string, filters?: ListFilters) => {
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

  const rows = await db
    .select(sessionColumns)
    .from(sessions)
    .where(and(...conditions))
    .orderBy(sessions.created_at);

  return rows;
};

export const createSessionsDBService = (db: DbClient) => {
  const create = async (
    input: CreateInput,
    beforeInsert?: (row: { id: string; project_id: string | null }) => Promise<void>,
  ) => {
    const record = buildRecord(input);

    await beforeInsert?.(record);
    const created = await db.transaction(async (tx) => {
      if (input.instructionBinding && record.project_id) await lockStorageProject(tx, record.project_id);
      await tx.insert(sessions).values(record);
      if (input.instructionBinding && record.project_id)
        await bindSessionInstructions(tx, record.id, input.instructionBinding);
      await writeLegacyResourceLinks(tx, "session", record, input.anchors ?? []);
      const [row] = await tx.select(sessionColumns).from(sessions).where(eq(sessions.id, record.id));
      return row!;
    });
    return created;
  };

  const createQueuedWithEntry = async (
    input: CreateQueuedInput,
    beforeInsert?: (row: { id: string; project_id: string | null }) => Promise<void>,
  ) => {
    const record = buildRecord({ ...input, status: "queued" });
    const timestamp = nowTimestamp();

    await beforeInsert?.(record);
    const created = await db.transaction(async (tx) => {
      if (input.submission?.instructions) await lockStorageProject(tx, input.submission.project_id);
      await tx
        .insert(sessions)
        .values({ ...record, ...(input.submissionWorkspaceId ? { workspace_id: input.submissionWorkspaceId } : {}) });
      await writeLegacyResourceLinks(tx, "session", record, input.anchors ?? []);
      const [entry] = await tx
        .insert(session_queue_entries)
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
        .returning();
      await recordQueuedSubmission(tx, input, record.id, entry);
      const [row] = await tx.select(sessionColumns).from(sessions).where(eq(sessions.id, record.id));
      return row!;
    });

    return created;
  };

  const queueExistingWithEntry = async (input: QueueExistingInput) => {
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
        .set({ ...input.selection, status: "queued", updated_at: timestamp })
        .where(eq(sessions.id, input.id))
        .returning(sessionColumns);
      const updated = row ?? null;

      if (!updated) return { session: null, entry: null };

      const entry = await insertFollowUpEntry(tx, input, timestamp);
      return { session: updated, entry: entry ?? null };
    });
  };

  const insertEntryForActive = async (input: QueueExistingInput) => {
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
      const entry = await insertFollowUpEntry(tx, input, timestamp);
      if (entry && input.selection) {
        await tx
          .update(sessions)
          .set({ ...input.selection, updated_at: timestamp })
          .where(eq(sessions.id, input.id));
      }
      return entry ?? null;
    });
  };

  const get = createSessionRead(db);

  const update = (id: string, input: UpdateInput) => updateSession(db, id, input);

  const archive = async (id: string) => {
    const [updated] = await db
      .update(sessions)
      .set({ archived: true, updated_at: nowTimestamp() })
      .where(eq(sessions.id, id))
      .returning(sessionColumns);
    return updated ?? null;
  };

  // "Active" means the host believed a harness process was alive, whether it was working or
  // waiting for the person. Capacity accounting and the orphan sweep read the same set.
  const listActive = async () => {
    const rows = await db
      .select(sessionColumns)
      .from(sessions)
      .where(inArray(sessions.status, ACTIVE_SESSION_STATUSES));
    return rows;
  };

  const listByAgentSession = async (agent: string, agentSessionId: string) => {
    const rows = await db
      .select(sessionColumns)
      .from(sessions)
      .where(
        and(eq(sessions.agent, agent), eq(sessions.agent_session_id, agentSessionId), eq(sessions.archived, false)),
      )
      .orderBy(sessions.created_at);
    return rows;
  };

  const countActive = async () => {
    const [row] = await db
      .select({ value: count() })
      .from(sessions)
      .where(inArray(sessions.status, ACTIVE_SESSION_STATUSES));
    return row?.value ?? 0;
  };

  return {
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
    query: createSessionQuery(db),
    list: (projectId: string, filters?: ListFilters) => listSessions(db, projectId, filters),
    update,
    updateStatus: (id: string, status: SessionStatus, options?: SessionStatusGuards) =>
      updateSessionStatus(db, id, status, options),
    archive,
    remove: (id: string, prepareCheckpoint: Parameters<typeof removeSession>[2]) =>
      removeSession(db, id, prepareCheckpoint),
    listByStatus: async (status: SessionStatus) =>
      db.select(sessionColumns).from(sessions).where(eq(sessions.status, status)),
    listActive,
    listByAgentSession,
    countActive,
    ...createLegacyAnchorMutations(db, "session", async (tx, id) => {
      const [row] = await tx.select(sessionColumns).from(sessions).where(eq(sessions.id, id));
      return row!;
    }),
  };
};
