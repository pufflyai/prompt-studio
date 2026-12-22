import { and, eq, inArray, isNull } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { files, session_submissions, sessions, workspaces } from "../db/schemas.sqlite";
import { markHistoryChange } from "../sqlite-services/history-changes";
import { createSqliteResourceRemovals } from "../sqlite-services/resource-removals";
import { withSqliteFile } from "./file-operations";
import { sessionColumns, workspaceColumns } from "./local-columns";
import type { LocalLinkChange, LocalResourceCleanupHandlers, LocalResourceLinks } from "./local-resource-links";
import { admitLocalSource } from "./local-source-admission";
import type { createSqliteResourceCleanup } from "./resource-cleanup";
import { enrichLocalResource } from "./resource-views";
import {
  checkpointHasLocalReferences,
  sameCheckpoint,
  sessionCheckpoint,
  sessionIsBusy,
} from "./session-file-references";
import { withSessionOperation } from "./session-operations";
import { workspaceSessionLink } from "./workspace-link";

type Session = typeof sessions.$inferSelect;
type File = typeof files.$inferSelect;
type Prepare = (file: File, options?: { retainSourceUntilCommit?: boolean }) => Promise<unknown>;
interface RemovalInput {
  db: SqliteDbClient;
  links: LocalResourceLinks;
  cleanup: ReturnType<typeof createSqliteResourceCleanup>;
  handlers: LocalResourceCleanupHandlers;
}
const rollback = async (value: unknown) => {
  if (value && typeof value === "object" && "rollback" in value && typeof value.rollback === "function")
    await value.rollback();
};
const readSources = async (
  db: SqliteDbClient,
  links: LocalResourceLinks,
  changes: LocalLinkChange[],
  removedId: string,
  projectId: string | null,
) => {
  const sources = changes
    .filter(
      ({ source }) =>
        source.extensionId === "pstdio" &&
        !source.device &&
        projectId !== null &&
        (!source.projectId || source.projectId === projectId),
    )
    .map(({ source }) => source);
  const sessionIds = [
    ...new Set(sources.filter((source) => source.type === "session" && source.id !== removedId).map(({ id }) => id)),
  ];
  const workspaceIds = [...new Set(sources.filter((source) => source.type === "workspace").map(({ id }) => id))];
  const readSessions = (ids: string[]) =>
    db
      .select(sessionColumns)
      .from(sessions)
      .where(and(inArray(sessions.id, ids), eq(sessions.project_id, projectId!)))
      .all();
  const readWorkspaces = (ids: string[]) =>
    db
      .select(workspaceColumns)
      .from(workspaces)
      .where(and(inArray(workspaces.id, ids), eq(workspaces.project_id, projectId!), isNull(workspaces.deleted_at)))
      .all();
  const sessionRows: ReturnType<typeof readSessions> = [];
  const workspaceRows: ReturnType<typeof readWorkspaces> = [];
  for (let offset = 0; offset < sessionIds.length; offset += 200)
    sessionRows.push(...readSessions(sessionIds.slice(offset, offset + 200)));
  for (let offset = 0; offset < workspaceIds.length; offset += 200)
    workspaceRows.push(...readWorkspaces(workspaceIds.slice(offset, offset + 200)));
  return {
    sessionSources: await enrichLocalResource("session", links, sessionRows),
    workspaceSources: await enrichLocalResource("workspace", links, workspaceRows),
  };
};
const commitRemoval = (db: SqliteDbClient, expected: Session, candidate: File | null, used: boolean) =>
  db.transaction(
    (tx) => {
      const current = tx.select().from(sessions).where(eq(sessions.id, expected.id)).get();
      if (!current) return { status: "missing" as const };
      if (sessionIsBusy(tx, current) || current.session_file_id !== expected.session_file_id)
        return { status: "busy" as const };
      const file = candidate ? tx.select().from(files).where(eq(files.id, candidate.id)).get() : undefined;
      const checkpointId =
        candidate &&
        sameCheckpoint(candidate, file) &&
        !used &&
        !checkpointHasLocalReferences(tx, current.id, candidate.id)
          ? candidate.id
          : undefined;
      const link = workspaceSessionLink(current);
      tx.update(session_submissions)
        .set({ deleted_at: new Date().toISOString(), assistant_message_ids: [] })
        .where(eq(session_submissions.session_id, current.id))
        .run();
      tx.delete(sessions).where(eq(sessions.id, current.id)).run();
      markHistoryChange(tx, "session", current.id, current.project_id);
      if (current.project_id)
        createSqliteResourceRemovals(tx).enqueue({ kind: "session", id: current.id, projectId: current.project_id });
      if (checkpointId) tx.delete(files).where(eq(files.id, checkpointId)).run();
      return { status: "removed" as const, session: current, links: link ? [link] : [], checkpointId };
    },
    { behavior: "immediate" },
  );
const prepareAndCommit = async (input: RemovalInput, source: Session, candidate: File | null, prepare: Prepare) => {
  let prepared: unknown;
  try {
    if (candidate) prepared = await prepare(candidate, { retainSourceUntilCommit: true });
    return await admitLocalSource(input.links, "session", source, async () => {
      const result = candidate
        ? await input.links.runWithFileReferences(candidate.project_id, candidate.id, (used) =>
            commitRemoval(input.db, source, candidate, used),
          )
        : commitRemoval(input.db, source, null, false);
      const changes =
        result.status === "removed" && source.project_id
          ? await input.cleanup.afterRemove({ kind: "session", id: source.id, projectId: source.project_id })
          : [];
      return { prepared, result, changes };
    });
  } catch (error) {
    try {
      await rollback(prepared);
    } catch (recovery) {
      throw new AggregateError([error, recovery], "Session deletion failed and file recovery is pending");
    }
    throw error;
  }
};
const finishRemoval = async (
  input: RemovalInput,
  source: Session,
  candidate: File | null,
  prepared: unknown,
  result: Extract<ReturnType<typeof commitRemoval>, { status: "removed" }>,
  changes: LocalLinkChange[],
) => {
  const { db, links, handlers } = input;
  const resource = { type: "session", id: source.id, projectId: source.project_id!, extensionId: "pstdio" };
  if (result.checkpointId !== candidate?.id) {
    try {
      await rollback(prepared);
    } catch (error) {
      handlers.onCleanupError(error, resource);
    }
  }
  let sources: Awaited<ReturnType<typeof readSources>> = { sessionSources: [], workspaceSources: [] };
  try {
    sources = await readSources(db, links, changes, source.id, source.project_id);
  } catch (error) {
    handlers.onCleanupError(error, resource);
  }
  return { ...result, changes, ...sources };
};

export const createSqliteSessionRemovalOwner =
  (db: SqliteDbClient) =>
  <T>(id: string, run: () => Promise<T>) =>
    withSessionOperation(db, id, () => {
      const source = db.select().from(sessions).where(eq(sessions.id, id)).get();
      const file = source ? sessionCheckpoint(db, source) : null;
      return file ? withSqliteFile(db, file.id, run) : run();
    });

export const createSqliteSessionRemoval = (input: RemovalInput) => (id: string, prepare: Prepare) =>
  withSessionOperation(input.db, id, async () => {
    const { db } = input;
    const source = db.select().from(sessions).where(eq(sessions.id, id)).get();
    if (!source) return { status: "missing" as const };
    if (sessionIsBusy(db, source)) return { status: "busy" as const };
    const file = sessionCheckpoint(db, source);
    const candidate = file && !checkpointHasLocalReferences(db, id, file.id) ? file : null;
    const remove = async () => {
      const { result, prepared, changes } = await prepareAndCommit(input, source, candidate, prepare);
      if (result.status !== "removed") {
        await rollback(prepared);
        return result;
      }
      return finishRemoval(input, source, candidate, prepared, result, changes);
    };
    return candidate ? withSqliteFile(db, candidate.id, remove) : remove();
  });
