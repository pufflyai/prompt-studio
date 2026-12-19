import { eq } from "drizzle-orm";
import type { ResourceAnchor } from "pstdio-api-contracts/extension-kernel";
import type { SqliteDbClient as DbClient } from "../db/connection.sqlite";
import { type session_queue_entries, sessions } from "../db/schemas.sqlite";
import { sessionColumns } from "./local-columns";
import type { SubmissionAdmission } from "./submissions";
export type SessionRecord = Omit<typeof sessions.$inferSelect, "workspace_id">;
type HarnessParamsJson = Record<string, string | boolean>;
export type SessionStatus =
  | "in_progress"
  | "awaiting_input"
  | "queued"
  | "completed"
  | "failed"
  | "cancelled"
  | "disconnected";
export type CreateInput = {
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
};

export type CreateQueuedInput = Omit<CreateInput, "status"> & {
  submission?: SubmissionAdmission;
  submissionWorkspaceId?: string;
  prompt: string;
  request_kind: string;
  sender_json?: typeof session_queue_entries.$inferInsert.sender_json;
  question_response_json?: unknown;
  attachments_json?: Array<{
    file_id: string;
  }>;
  params_json?: HarnessParamsJson;
};
export type QueueExistingInput = {
  submission?: SubmissionAdmission;
  selection?: Pick<UpdateInput, "last_selected_model" | "params_json">;
  expectedRun?: {
    status: string;
    startedAt: string | null;
    endedAt: string | null;
  };
  model?: string | null;
  id: string;
  prompt: string;
  request_kind: string;
  sender_json?: typeof session_queue_entries.$inferInsert.sender_json;
  question_response_json?: unknown;
  attachments_json?: Array<{
    file_id: string;
  }>;
  params_json?: HarnessParamsJson;
};
export type ListFilters = {
  status?: SessionStatus;
  agent?: string;
  includeArchived?: boolean;
};
export type UpdateInput = Partial<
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
> & {
  contentEvent?:
    | {
        kind: "reply";
        id: string;
        textDigest: string;
      }
    | {
        kind: "input";
        id: string;
      };
};
export const nowTimestamp = () => new Date().toISOString();
export const buildRecord = (input: CreateInput) => {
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
export const updateSession = (db: DbClient, id: string, input: UpdateInput) => {
  const { contentEvent, ...fields } = input;
  if (contentEvent) {
    return db.transaction((tx) => {
      const [current] = tx
        .select({ positions: sessions.change_positions })
        .from(sessions)
        .where(eq(sessions.id, id))
        .all();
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
      const [row] = tx
        .update(sessions)
        .set({ ...fields, change_positions: positions, updated_at: nowTimestamp() })
        .where(eq(sessions.id, id))
        .returning(sessionColumns)
        .all();
      return row!;
    });
  }
  const [updated] = db
    .update(sessions)
    .set({ ...fields, updated_at: nowTimestamp() })
    .where(eq(sessions.id, id))
    .returning(sessionColumns)
    .all();
  return updated ?? null;
};
