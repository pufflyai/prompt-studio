import { eq } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { session_queue_entries, sessions, workspaces } from "../db/schemas.sqlite";
import type { CoreClient } from "./client";
import { markHistoryChange } from "./history-changes";

type Methods = Record<string, (...args: never[]) => unknown>;
type Kind = "session" | "workspace" | "queue" | "file";
type Source = { kind: "session" | "workspace"; id: string; projectId: string | null };
type Sources = Map<string, Source>;
const isRead = (method: string) => /^(get|list|query|find|has|count|active|page)/.test(method);
const addSource = (db: CoreClient, sources: Sources, kind: Source["kind"], id: string) => {
  const row =
    kind === "session"
      ? db.select({ id: sessions.id, projectId: sessions.project_id }).from(sessions).where(eq(sessions.id, id)).get()
      : db
          .select({ id: workspaces.id, projectId: workspaces.project_id })
          .from(workspaces)
          .where(eq(workspaces.id, id))
          .get();
  if (row) sources.set(`${kind}:${id}`, { kind, id, projectId: row.projectId });
};
const resultSources = (db: CoreClient, value: unknown, sources: Sources) => {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) resultSources(db, item, sources);
    return;
  }
  const row = value as Record<string, unknown>;
  if (typeof row.session_id === "string") addSource(db, sources, "session", row.session_id);
  if (typeof row.id === "string" && (typeof row.project_id === "string" || row.project_id === null)) {
    let kind: Source["kind"] | undefined;
    if (typeof row.workspace_shorthand === "string") kind = "workspace";
    else if (typeof row.title === "string") kind = "session";
    if (kind) sources.set(`${kind}:${row.id}`, { kind, id: row.id, projectId: row.project_id });
  }
  for (const field of ["session", "record"]) if (row[field]) resultSources(db, row[field], sources);
};
const queueSources = (db: CoreClient, name: string, args: unknown[], sources: Sources) => {
  const first = args[0];
  if (typeof first === "string") addSource(db, sources, "session", first);
  if (first && typeof first === "object") {
    const input = first as { session_id?: string; sessionId?: string };
    const id = input.session_id ?? input.sessionId;
    if (id) addSource(db, sources, "session", id);
  }
  for (const position of name === "swapPending" ? [first, args[2]] : [first]) {
    if (typeof position !== "number") continue;
    const entry = db
      .select({ sessionId: session_queue_entries.session_id })
      .from(session_queue_entries)
      .where(eq(session_queue_entries.queue_position, position))
      .get();
    if (entry) addSource(db, sources, "session", entry.sessionId);
  }
};
const sourcesBefore = (db: CoreClient, kind: Kind, name: string, args: unknown[]) => {
  const sources: Sources = new Map();
  const first = args[0];
  if (kind === "session" || kind === "workspace") {
    if (typeof first === "string") addSource(db, sources, kind, first);
    else if (first && typeof first === "object" && "id" in first && typeof first.id === "string")
      addSource(db, sources, kind, first.id);
  }
  if (kind === "queue") queueSources(db, name, args, sources);
  if (kind === "file" && typeof first === "string") {
    for (const row of db.select({ id: sessions.id }).from(sessions).where(eq(sessions.session_file_id, first)).all())
      addSource(db, sources, "session", row.id);
    for (const row of db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.startup_log_file_id, first))
      .all())
      addSource(db, sources, "workspace", row.id);
  }
  return sources;
};
const unchanged = (result: unknown) =>
  result === null ||
  result === false ||
  (result &&
    typeof result === "object" &&
    (("status" in result && ["busy", "missing"].includes(String(result.status))) ||
      ("created" in result && result.created === false) ||
      ("session" in result && "entry" in result && result.session === null && result.entry === null)));

// Sync app mutations and their coalesced publication cursor commit in the same app.db transaction.
export const withHistoryJournal = <T extends Methods>(db: SqliteDbClient, kind: Kind, methods: T) =>
  Object.fromEntries(
    Object.entries(methods).map(([name, method]) => [
      name,
      isRead(name)
        ? method
        : (...args: never[]) =>
            db.transaction(
              (tx) => {
                const sources = sourcesBefore(tx, kind, name, args);
                const result = method(...args);
                if (unchanged(result)) return result;
                resultSources(tx, result, sources);
                for (const source of sources.values()) markHistoryChange(tx, source.kind, source.id, source.projectId);
                return result;
              },
              { behavior: "immediate" },
            ),
    ]),
  ) as unknown as T;
