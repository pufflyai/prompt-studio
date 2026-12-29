import { eq } from "drizzle-orm";
import type { ResourceAnchor } from "pst-api-contracts/extension-kernel";
import type { DbClient } from "../../../db/connection.pglite";
import { sessions } from "../../../db/schemas.pg";
import { createLegacyAnchorMutations, sessionColumns, writeLegacyResourceLinks } from "../legacy-resource-links";
import { createSessionImportOperations } from "./session-import";
import { createSessionQuery } from "./session-query";
import { createSessionRead } from "./session-read";

type SessionRecord = Omit<typeof sessions.$inferSelect, "workspace_id">;
type HarnessParamsJson = Record<string, string | boolean>;
type SessionStatus =
  | "in_progress"
  | "awaiting_input"
  | "queued"
  | "completed"
  | "failed"
  | "cancelled"
  | "disconnected";

type CreateInput = {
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

const nowTimestamp = () => new Date().toISOString();

const buildRecord = (input: CreateInput) => {
  const timestamp = nowTimestamp();

  const record: SessionRecord = {
    id: crypto.randomUUID(),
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

export const createSessionsDBService = (db: DbClient) => {
  const create = async (
    input: CreateInput,
    beforeInsert?: (row: { id: string; project_id: string | null }) => Promise<void>,
  ) => {
    const record = buildRecord(input);

    await beforeInsert?.(record);
    const created = await db.transaction(async (tx) => {
      await tx.insert(sessions).values(record);
      await writeLegacyResourceLinks(tx, "session", record, input.anchors ?? []);
      const [row] = await tx.select(sessionColumns).from(sessions).where(eq(sessions.id, record.id));
      return row!;
    });
    return created;
  };

  const get = createSessionRead(db);

  return {
    ...createSessionImportOperations(db),
    create,
    get,
    query: createSessionQuery(db),
    ...createLegacyAnchorMutations(db, "session", async (tx, id) => {
      const [row] = await tx.select(sessionColumns).from(sessions).where(eq(sessions.id, id));
      return row!;
    }),
  };
};
