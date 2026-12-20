import { createHash } from "node:crypto";
import { and, eq, gte, lt } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { meta, sessions } from "../db/schemas.sqlite";
import type { CoreClient } from "../sqlite-services/client";
import { createSqliteMetaService } from "../sqlite-services/local-state";

interface Range {
  start: number;
  end: number;
  hash: string;
}
interface SessionLogStorage {
  append(project: string, id: string, offset: number, line: string): Range;
  read(project: string, id: string, range: Range): string;
  remove(project: string, id: string): void;
}
interface Event {
  projectId: string;
  resourceId: string;
  resourceType: string;
  eventType: string;
  summary: string;
  payload: Record<string, unknown>;
}
type Ended = Pick<
  typeof sessions.$inferSelect,
  "project_id" | "id" | "last_request_started" | "last_request_ended" | "status"
>;
const projectPrefix = (project: string) => `session-log:${createHash("sha256").update(project).digest("hex")}:`;
const key = (project: string, id: string) => projectPrefix(project) + createHash("sha256").update(id).digest("hex");
const checkpoint = (db: CoreClient, project: string, id: string) => {
  const stored = createSqliteMetaService(db).get(key(project, id));
  if (stored === null) return { bytes: 0, exit: undefined };
  const { bytes, exit } = stored as { bytes: number; exit?: Range };
  if (
    !Number.isSafeInteger(bytes) ||
    bytes < 1 ||
    (exit !== undefined &&
      (!Number.isSafeInteger(exit.start) ||
        !Number.isSafeInteger(exit.end) ||
        exit.start < 0 ||
        exit.end <= exit.start ||
        exit.end > bytes ||
        typeof exit.hash !== "string"))
  )
    throw new Error("Invalid session log checkpoint");
  return { bytes, exit };
};
// Project storage removal clears the files before this registry cascade.
// Single-session removal uses the existing retryable resource cleanup receipt.
export const dropSessionLogs = (db: CoreClient, project: string) => {
  const prefix = projectPrefix(project);
  db.delete(meta)
    .where(and(gte(meta.key, prefix), lt(meta.key, `${prefix}g`)))
    .run();
};
const defaults: Record<string, string> = { disconnected: "worker_lost", completed: "completed", failed: "failed" };
export const createSqliteSessionEvents = (db: SqliteDbClient, files: SessionLogStorage) => {
  const append = (tx: CoreClient, event: Event, exit: boolean) => {
    const { projectId, resourceId } = event;
    const previous = checkpoint(tx, projectId, resourceId);
    const entry = files.append(
      projectId,
      resourceId,
      previous.bytes,
      JSON.stringify({ ...event, createdAt: new Date().toISOString() }),
    );
    createSqliteMetaService(tx).set(key(projectId, resourceId), {
      bytes: entry.end,
      exit: exit ? entry : previous.exit,
    });
  };
  return {
    recordExit(tx: CoreClient, row: Ended, cause?: string) {
      if (!row.project_id || !row.last_request_ended) return;
      append(
        tx,
        {
          projectId: row.project_id,
          resourceId: row.id,
          resourceType: "session",
          eventType: "session_execution_ended",
          summary: "Execution ended",
          payload: {
            cause: cause ?? defaults[row.status] ?? "unknown",
            status: row.status,
            startedAt: row.last_request_started,
            endedAt: row.last_request_ended,
          },
        },
        true,
      );
    },
    removeSessionEvents(projectId: string, id: string) {
      files.remove(projectId, id);
      createSqliteMetaService(db).remove(key(projectId, id));
    },
    appendSessionEvent(event: Event) {
      if (event.resourceType !== "session" || event.eventType === "session_execution_ended")
        throw new Error("Invalid session event");
      db.transaction(
        (tx) => {
          const current = tx
            .select({ project: sessions.project_id })
            .from(sessions)
            .where(eq(sessions.id, event.resourceId))
            .get();
          if (!current || current.project !== event.projectId)
            throw new Error("Session event belongs to another project");
          append(tx, event, false);
        },
        { behavior: "immediate" },
      );
    },
    lastSessionExit(projectId: string, id: string) {
      const { exit } = checkpoint(db, projectId, id);
      if (!exit) return null;
      const entry: Event = JSON.parse(files.read(projectId, id, exit));
      if (entry.projectId !== projectId || entry.resourceId !== id || entry.eventType !== "session_execution_ended")
        throw new Error("Invalid session exit event");
      return entry.payload;
    },
  };
};
export type SessionExitWriter = ReturnType<typeof createSqliteSessionEvents>["recordExit"];
