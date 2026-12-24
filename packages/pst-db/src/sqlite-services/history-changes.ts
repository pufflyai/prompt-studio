import { and, asc, eq, gt, gte, isNull, lt, sql } from "drizzle-orm";
import { meta, projects, sessions, workspaces } from "../db/schemas.sqlite";
import { type CoreClient, now } from "./client";
import {
  claimHistorySource,
  dropProjectHistoryOwners,
  type HistorySourceOwner,
  historySourceOwner,
  isHistorySourceOwner,
} from "./history-ownership";
import { captureSessionHistory, captureWorkspaceHistory } from "./history-snapshot";

type Kind = "session" | "workspace";
export type HistoryChange = { kind: Kind; id: string; projectId: string | null; revision: number; deleted: boolean };
const revisionKey = "history:revision";
const dirtyPrefix = "history:dirty:";
const keyFor = (kind: Kind, id: string) => `${dirtyPrefix}${JSON.stringify([kind, id])}`;
const historyRevision = (db: CoreClient) => {
  const revision = db.select({ value: meta.value }).from(meta).where(eq(meta.key, revisionKey)).get()?.value ?? 0;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0)
    throw new Error("Invalid local history revision");
  return revision;
};
const parseChange = (value: unknown) => {
  const change = value as Partial<HistoryChange> | null;
  if (
    !change ||
    !["session", "workspace"].includes(change.kind ?? "") ||
    typeof change.id !== "string" ||
    !Number.isSafeInteger(change.revision) ||
    change.revision! < 1 ||
    typeof change.deleted !== "boolean" ||
    (change.projectId !== null && typeof change.projectId !== "string")
  )
    throw new Error("Invalid local history change metadata");
  return change as HistoryChange;
};

// Coalesce each entity's current state; acknowledgements remove it only after its private item is durable.
export const markHistoryChange = (db: CoreClient, kind: Kind, id: string, previousProjectId?: string | null) => {
  const current = historyRevision(db);
  if (current >= Number.MAX_SAFE_INTEGER) throw new Error("Invalid local history revision");
  const revision = current + 1;
  const row =
    kind === "session"
      ? db.select({ id: sessions.id, projectId: sessions.project_id }).from(sessions).where(eq(sessions.id, id)).get()
      : db
          .select({ id: workspaces.id, projectId: workspaces.project_id, deletedAt: workspaces.deleted_at })
          .from(workspaces)
          .where(eq(workspaces.id, id))
          .get();
  const deleted = !row || ("deletedAt" in row && row.deletedAt !== null);
  const previous = db
    .select({ value: meta.value })
    .from(meta)
    .where(eq(meta.key, keyFor(kind, id)))
    .get()?.value;
  let projectId = row?.projectId;
  if (!row) {
    projectId = previousProjectId;
    if (projectId === undefined && previous !== undefined) projectId = parseChange(previous).projectId;
  }
  if (projectId === undefined) throw new Error("Deleted history source needs its project identity");
  if (projectId === null) return null;
  const change = { kind, id, projectId, revision, deleted } satisfies HistoryChange;
  for (const [key, value] of [
    [revisionKey, revision],
    [keyFor(kind, id), change],
  ] as const)
    db.insert(meta).values({ key, value }).onConflictDoUpdate({ target: meta.key, set: { value } }).run();
  return change;
};

export const createSqliteHistoryChangesService = (db: CoreClient) => ({
  touchLinkSource(kind: Kind | "project", projectId: string, id: string) {
    const stamp = { updated_at: now() };
    if (kind === "project") {
      if (id === projectId)
        db.update(projects)
          .set(stamp)
          .where(and(eq(projects.id, id), isNull(projects.deleted_at)))
          .run();
      return;
    }
    const table = kind === "session" ? sessions : workspaces;
    db.update(table)
      .set(stamp)
      .where(
        and(
          eq(table.id, id),
          eq(table.project_id, projectId),
          kind === "workspace" ? isNull(workspaces.deleted_at) : undefined,
        ),
      )
      .run();
  },
  // Pending approvals live in the session host. Journal their invalidation
  // without changing the user-visible timestamps or reviving a removed row.
  requestSessionPublication(id: string) {
    return db.transaction(
      (tx) => {
        if (!tx.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, id)).get()) return false;
        return !!markHistoryChange(tx, "session", id);
      },
      { behavior: "immediate" },
    );
  },
  /** Existing committed journal clock; a notification hint never replaces pending/capture authority. */
  revision: () => historyRevision(db),
  change(kind: Kind, id: string) {
    const value = db
      .select({ value: meta.value })
      .from(meta)
      .where(eq(meta.key, keyFor(kind, id)))
      .get()?.value;
    return value === undefined ? null : parseChange(value);
  },
  owner: (kind: Kind, id: string) => historySourceOwner(db, kind, id),
  claim(kind: Kind, id: string, projectId: string, owner: HistorySourceOwner) {
    return db.transaction(
      (tx) => {
        const project = tx
          .select({ id: projects.id })
          .from(projects)
          .where(and(eq(projects.id, projectId), isNull(projects.deleted_at)))
          .get();
        if (!project) throw new Error("History source project not found");
        const table = kind === "session" ? sessions : workspaces;
        const source = tx.select({ projectId: table.project_id }).from(table).where(eq(table.id, id)).get();
        if (source && source.projectId !== projectId) throw new Error("History source belongs to another project");
        // Admission can precede insertion or fail afterward. The project still owns claim retirement.
        return claimHistorySource(tx, { kind, id, projectId }, owner);
      },
      { behavior: "immediate" },
    );
  },
  pending(limit = 200, after?: Pick<HistoryChange, "kind" | "id">) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error("Invalid local history page");
    // The primary-key range and order stop at the requested page, without sorting/scanning all metadata.
    return db
      .select({ value: meta.value })
      .from(meta)
      .where(
        and(
          gte(meta.key, dirtyPrefix),
          lt(meta.key, "history:dirty;"),
          after ? gt(meta.key, keyFor(after.kind, after.id)) : undefined,
        ),
      )
      .orderBy(asc(meta.key))
      .limit(limit)
      .all()
      .map(({ value }) => parseChange(value));
  },
  capture(kind: Kind, id: string, revision: number, owner: HistorySourceOwner) {
    return db.transaction(
      (tx) => {
        const value = tx
          .select({ value: meta.value })
          .from(meta)
          .where(eq(meta.key, keyFor(kind, id)))
          .get()?.value;
        if (value === undefined) return null;
        const change = parseChange(value);
        if (change.revision !== revision) return null;
        // A removed unclaimed source has no history left to adopt; retain its retirement marker.
        if (change.deleted && !historySourceOwner(tx, kind, id)) return null;
        if (!claimHistorySource(tx, change, owner)) return null;
        return kind === "session" ? captureSessionHistory(tx, change) : captureWorkspaceHistory(tx, change);
      },
      { behavior: "immediate" },
    );
  },
  ack(kind: Kind, id: string, revision: number, owner: HistorySourceOwner) {
    if (!isHistorySourceOwner(db, kind, id, owner)) return false;
    return !!db
      .delete(meta)
      .where(and(eq(meta.key, keyFor(kind, id)), eq(sql<number>`json_extract(${meta.value}, '$.revision')`, revision)))
      .returning({ key: meta.key })
      .get();
  },
});

export type HistoryCapture = NonNullable<ReturnType<ReturnType<typeof createSqliteHistoryChangesService>["capture"]>>;

// Project deletion owns the records-space teardown; its pending publications must not outlive that lifecycle.
export const dropProjectHistoryChanges = (db: CoreClient, projectId: string) => {
  dropProjectHistoryOwners(db, projectId);
  return db
    .delete(meta)
    .where(
      and(
        gte(meta.key, dirtyPrefix),
        lt(meta.key, "history:dirty;"),
        eq(sql<string>`json_extract(${meta.value}, '$.projectId')`, projectId),
      ),
    )
    .run();
};
