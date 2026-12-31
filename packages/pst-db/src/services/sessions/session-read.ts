import { and, eq, inArray } from "drizzle-orm";
import type { DbClient } from "../../db/connection.pglite";
import { sessions } from "../../db/schemas.pg";
import { historyAnchorProjection, sessionColumns } from "../legacy-resource-links";

export const createSessionRead =
  (db: DbClient) =>
  async (id: string, options: { includeIncomingAnchors?: boolean } = {}) => {
    const [row] = await db
      .select({
        ...sessionColumns,
        ...(options.includeIncomingAnchors ? { anchors_json: historyAnchorProjection(sessions, "session") } : {}),
      })
      .from(sessions)
      .where(eq(sessions.id, id));
    return row ?? null;
  };

// Archived sessions still own their native thread and may have a turn in progress.
export const createAgentSessionLookup = (db: DbClient) => async (agent: string, agentSessionId: string) => {
  const [match] = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.agent, agent), eq(sessions.agent_session_id, agentSessionId)))
    .limit(1);
  return Boolean(match);
};

export const createLinkedSessionIds = (db: DbClient) => async (agent: string, ids: string[]) => {
  if (!ids.length) return new Set<string>();
  const rows = await db
    .select({ id: sessions.agent_session_id })
    .from(sessions)
    .where(and(eq(sessions.agent, agent), inArray(sessions.agent_session_id, ids)));
  return new Set(rows.map((row) => row.id));
};
