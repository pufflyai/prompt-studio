import { and, eq, inArray, isNull } from "drizzle-orm";
import { maxSharedQueueRequests } from "pstdio-api-contracts";
import { files, session_queue_entries, sessions, workspaces } from "../db/schemas.sqlite";
import type { CoreClient } from "./client";
import type { HistoryChange } from "./history-changes";

const sourceFile = (db: CoreClient, id: string | null) =>
  id ? (db.select().from(files).where(eq(files.id, id)).get() ?? null) : null;

export const captureSessionHistory = (db: CoreClient, change: HistoryChange) => {
  const row = db.select().from(sessions).where(eq(sessions.id, change.id)).get() ?? null;
  if (change.deleted !== !row || (row && row.project_id !== change.projectId))
    throw new Error("Session changed without a matching history revision");
  const file = sourceFile(db, row?.session_file_id ?? null);
  const entries = row
    ? db
        .select({
          queue_position: session_queue_entries.queue_position,
          revision: session_queue_entries.revision,
          prompt: session_queue_entries.prompt,
          model: session_queue_entries.model,
          request_kind: session_queue_entries.request_kind,
          steering_delivery_json: session_queue_entries.steering_delivery_json,
        })
        .from(session_queue_entries)
        .where(
          and(
            eq(session_queue_entries.session_id, change.id),
            isNull(session_queue_entries.dispatch_started_at),
            isNull(session_queue_entries.steering_delivery_json),
            inArray(session_queue_entries.request_kind, ["start", "follow_up"]),
          ),
        )
        .orderBy(session_queue_entries.queue_position)
        .limit(maxSharedQueueRequests)
        .all()
    : [];
  const transcript = file?.hash ? { path: file.storage_path, sha256: file.hash, byteLength: file.size_bytes } : null;
  return { kind: "session" as const, change, row, file, entries, transcript };
};
export const captureWorkspaceHistory = (db: CoreClient, change: HistoryChange) => {
  const row = db.select().from(workspaces).where(eq(workspaces.id, change.id)).get() ?? null;
  if (change.deleted !== (!row || row.deleted_at !== null) || (row && row.project_id !== change.projectId))
    throw new Error("Workspace changed without a matching history revision");
  return { kind: "workspace" as const, change, row, file: sourceFile(db, row?.startup_log_file_id ?? null) };
};
