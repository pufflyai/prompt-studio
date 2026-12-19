import { and, eq, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { files, session_queue_entries as queue, sessions, workspaces } from "../db/schemas.sqlite";
import type { CoreClient } from "../sqlite-services/client";

export const sessionIsBusy = (db: CoreClient, row: typeof sessions.$inferSelect) =>
  ["in_progress", "awaiting_input", "queued"].includes(row.status) ||
  !!db
    .select({ id: queue.queue_position })
    .from(queue)
    .where(
      and(eq(queue.session_id, row.id), or(isNull(queue.dispatch_started_at), isNotNull(queue.steering_delivery_json))),
    )
    .limit(1)
    .get();
export const sessionCheckpoint = (db: CoreClient, row: typeof sessions.$inferSelect) => {
  if (!row.session_file_id || !row.project_id) return null;
  const file = db
    .select()
    .from(files)
    .where(
      and(
        eq(files.id, row.session_file_id),
        eq(files.file_kind, "session_messages"),
        eq(files.project_id, row.project_id),
      ),
    )
    .get();
  return file && (file.owner === null || file.owner === "pstdio") ? file : null;
};
export const checkpointHasLocalReferences = (db: CoreClient, sessionId: string, fileId: string) =>
  !!db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(ne(sessions.id, sessionId), eq(sessions.session_file_id, fileId)))
    .limit(1)
    .get() ||
  !!db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(ne(sessions.id, sessionId), eq(sessions.original_session_id, sessionId)))
    .limit(1)
    .get() ||
  !!db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.startup_log_file_id, fileId))
    .limit(1)
    .get() ||
  !!db
    .select({ id: queue.queue_position })
    .from(queue)
    .where(
      and(
        ne(queue.session_id, sessionId),
        sql`EXISTS (SELECT 1 FROM json_each(${queue.attachments_json}) attachment WHERE json_extract(attachment.value, '$.file_id') = ${fileId})`,
      ),
    )
    .limit(1)
    .get();
export const sameCheckpoint = (before: typeof files.$inferSelect, current: typeof files.$inferSelect | undefined) =>
  !!current &&
  ["storage_path", "project_id", "file_kind", "hash", "size_bytes", "updated_at", "owner", "scope", "path"].every(
    (key) => before[key as keyof typeof before] === current[key as keyof typeof current],
  );
