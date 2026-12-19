import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { notifications as rows } from "../db/schemas.sqlite";
import { type CoreClient, now } from "./client";

type Status = "open" | "read" | "snoozed" | "done" | "dismissed" | "expired";
type NewNotification = Pick<typeof rows.$inferInsert, "project_id" | "source" | "origin" | "title" | "kind"> &
  Partial<
    Omit<typeof rows.$inferInsert, "project_id" | "source" | "origin" | "title" | "kind" | "created_at" | "updated_at">
  > & { terminalCooldownMs?: number };
const live: Status[] = ["open", "read", "snoozed"];
const terminal: Status[] = ["done", "dismissed", "expired"];

const findDedupe = (db: CoreClient, projectId: string, key: string, statuses: Status[]) =>
  db
    .select()
    .from(rows)
    .where(and(eq(rows.project_id, projectId), eq(rows.dedupe_key, key), inArray(rows.status, statuses)))
    .orderBy(desc(rows.updated_at), desc(rows.id))
    .limit(1)
    .get();
const updateLive = (db: CoreClient, input: NewNotification, existing: typeof rows.$inferSelect, stamp: string) =>
  db
    .update(rows)
    .set({
      title: input.title,
      body: input.body ?? null,
      kind: input.kind,
      priority: input.priority ?? existing.priority,
      status: existing.status === "read" ? "open" : existing.status,
      read_at: existing.status === "read" ? null : existing.read_at,
      target_json: input.target_json ?? null,
      actions_json: input.actions_json ?? [],
      related_json: input.related_json ?? [],
      metadata_json: input.metadata_json ?? null,
      snoozed_until: input.snoozed_until ?? existing.snoozed_until,
      expires_at: input.expires_at ?? null,
      updated_at: stamp,
    })
    .where(eq(rows.id, existing.id))
    .returning()
    .get()!;

const notificationValues = (input: NewNotification, stamp: string) => {
  const { terminalCooldownMs: _cooldown, ...values } = input;
  const status = input.status ?? (input.snoozed_until ? "snoozed" : "open");
  return {
    ...values,
    id: input.id ?? crypto.randomUUID(),
    status,
    read_at: status === "read" ? stamp : null,
    resolved_at: terminal.includes(status) ? stamp : null,
    created_at: stamp,
    updated_at: stamp,
  };
};

// Notifications stay in the person's inbox until explicit deletion or project deletion.
export const createSqliteNotificationsService = (db: CoreClient) => ({
  get: (projectId: string, id: string) =>
    db
      .select()
      .from(rows)
      .where(and(eq(rows.project_id, projectId), eq(rows.id, id)))
      .get() ?? null,
  create(input: NewNotification) {
    return db.transaction(
      (tx) => {
        const stamp = now();
        const terminalCooldownMs = input.terminalCooldownMs ?? 30_000;
        if (input.dedupe_key) {
          const existing = findDedupe(tx, input.project_id, input.dedupe_key, live);
          if (existing) return updateLive(tx, input, existing, stamp);
          const previous = findDedupe(tx, input.project_id, input.dedupe_key, terminal);
          if (previous && Date.parse(stamp) - Date.parse(previous.updated_at) <= terminalCooldownMs) return previous;
        }
        return tx.insert(rows).values(notificationValues(input, stamp)).returning().get()!;
      },
      { behavior: "immediate" },
    );
  },
  list(input: {
    projectId: string;
    status?: Status;
    resourceType?: string;
    resourceId?: string;
    before?: { updatedAt: string; id: string };
    limit?: number;
  }) {
    const conditions = [eq(rows.project_id, input.projectId), eq(rows.status, input.status ?? "open")];
    if (input.resourceType) conditions.push(sql`json_extract(${rows.target_json}, '$.type') = ${input.resourceType}`);
    if (input.resourceId) conditions.push(sql`json_extract(${rows.target_json}, '$.id') = ${input.resourceId}`);
    if (input.before)
      conditions.push(
        or(
          lt(rows.updated_at, input.before.updatedAt),
          and(eq(rows.updated_at, input.before.updatedAt), lt(rows.id, input.before.id)),
        )!,
      );
    return db
      .select()
      .from(rows)
      .where(and(...conditions))
      .orderBy(desc(rows.updated_at), desc(rows.id))
      .limit(Math.max(1, Math.min(200, input.limit ?? 50)))
      .all();
  },
  setStatus(projectId: string, id: string, status: Status, snoozedUntil: string | null = null) {
    const stamp = now();
    return (
      db
        .update(rows)
        .set({
          status,
          updated_at: stamp,
          resolved_at: terminal.includes(status) ? stamp : null,
          read_at: status === "read" ? stamp : undefined,
          snoozed_until: status === "snoozed" ? snoozedUntil : null,
        })
        .where(and(eq(rows.project_id, projectId), eq(rows.id, id), inArray(rows.status, live)))
        .returning()
        .get() ?? null
    );
  },
  remove: (projectId: string, id: string) =>
    db
      .delete(rows)
      .where(and(eq(rows.project_id, projectId), eq(rows.id, id)))
      .returning()
      .get() ?? null,
});
