import { and, eq, isNotNull } from "drizzle-orm";
import type { SqliteDbClient as DbClient } from "../db/connection.sqlite";
import { session_queue_entries } from "../db/schemas.sqlite";
export const setDispatchSenderBoundary = (db: DbClient, position: number, afterTurn: number, runStartedAt: string) =>
  db.transaction((tx) => {
    const [entry] = tx
      .select()
      .from(session_queue_entries)
      .where(
        and(eq(session_queue_entries.queue_position, position), isNotNull(session_queue_entries.dispatch_started_at)),
      )
      .all();
    if (!entry?.sender_json) return null;
    if (entry.sender_json.afterTurn !== undefined) return { entry, created: false };
    const [updated] = tx
      .update(session_queue_entries)
      .set({ sender_json: { ...entry.sender_json, afterTurn, runStartedAt } })
      .where(eq(session_queue_entries.queue_position, position))
      .returning()
      .all();
    return updated ? { entry: updated, created: true } : null;
  });
