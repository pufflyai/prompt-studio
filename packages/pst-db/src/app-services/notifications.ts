import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import type { SqliteDbClient as DbClient } from "../db/connection.sqlite";
import { notifications } from "../db/schemas.sqlite";
import { asyncService } from "./async-service";
import { createNotificationStatusDBService } from "./notification-status";
import {
  buildListConditions,
  type CreateInput,
  createNotificationRow,
  defaultTerminalCooldownMs,
  encodeCursor,
  isWithinCooldown,
  type ListInput,
  liveStatuses,
  type NotificationRow,
  type NotificationStatus,
  nowTimestamp,
  resolveLimit,
  terminalStatuses,
  type UpdateInput,
} from "./notification-values";
export const createNotificationsDBService = (db: DbClient) => {
  const get = (projectId: string, id: string) => {
    const [row] = db
      .select()
      .from(notifications)
      .where(and(eq(notifications.project_id, projectId), eq(notifications.id, id)))
      .all();
    return row ?? null;
  };
  const findLiveByDedupeKey = (projectId: string, dedupeKey: string) => {
    const [row] = db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.project_id, projectId),
          eq(notifications.dedupe_key, dedupeKey),
          inArray(notifications.status, liveStatuses),
        ),
      )
      .orderBy(desc(notifications.updated_at), desc(notifications.id))
      .limit(1)
      .all();
    return row ?? null;
  };
  const findLatestTerminalByDedupeKey = (projectId: string, dedupeKey: string) => {
    const [row] = db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.project_id, projectId),
          eq(notifications.dedupe_key, dedupeKey),
          inArray(notifications.status, terminalStatuses),
        ),
      )
      .orderBy(desc(notifications.updated_at), desc(notifications.id))
      .limit(1)
      .all();
    return row ?? null;
  };
  const updateLiveDedupe = (input: CreateInput, live: NotificationRow, timestamp: string) => {
    const nextStatus = live.status === "read" ? "open" : live.status;
    const [updated] = db
      .update(notifications)
      .set({
        title: input.title,
        body: input.body ?? null,
        kind: input.kind,
        priority: input.priority ?? live.priority,
        status: nextStatus,
        target_json: input.target_json ?? null,
        related_json: input.related_json ?? [],
        actions_json: input.actions_json ?? [],
        metadata_json: input.metadata_json ?? null,
        snoozed_until: input.snoozed_until ?? live.snoozed_until,
        expires_at: input.expires_at ?? null,
        read_at: nextStatus === "open" ? null : live.read_at,
        updated_at: timestamp,
      })
      .where(eq(notifications.id, live.id))
      .returning()
      .all();
    return updated;
  };
  const applyDedupe = (input: CreateInput, timestamp: string) => {
    if (!input.dedupe_key) return null;
    const live = findLiveByDedupeKey(input.project_id, input.dedupe_key);
    if (live) return updateLiveDedupe(input, live, timestamp);
    const terminal = findLatestTerminalByDedupeKey(input.project_id, input.dedupe_key);
    const cooldownMs = input.terminalCooldownMs ?? defaultTerminalCooldownMs;
    if (terminal && isWithinCooldown(terminal, timestamp, cooldownMs)) return terminal;
    return null;
  };
  const create = (input: CreateInput) => {
    const timestamp = nowTimestamp();
    const deduped = applyDedupe(input, timestamp);
    if (deduped) return deduped;
    const row = createNotificationRow(input, timestamp);
    db.insert(notifications).values(row).run();
    return row;
  };
  const list = (input: ListInput) => {
    const limit = resolveLimit(input.limit);
    const rows = db
      .select()
      .from(notifications)
      .where(and(...buildListConditions(input)))
      .orderBy(desc(notifications.updated_at), desc(notifications.id))
      .limit(limit + 1)
      .all();
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items.at(-1);
    return { items, nextCursor: hasMore && last ? encodeCursor({ updatedAt: last.updated_at, id: last.id }) : null };
  };
  const count = (input: Omit<ListInput, "cursor" | "limit">) => {
    const [row] = db
      .select({ count: sql<number>`count(*)` })
      .from(notifications)
      .where(and(...buildListConditions(input)))
      .all();
    return row?.count ?? 0;
  };
  const updateStatus = (
    projectId: string,
    id: string,
    status: NotificationStatus,
    extra: Partial<NotificationRow> = {},
  ) => {
    const timestamp = nowTimestamp();
    const [updated] = db
      .update(notifications)
      .set({
        status,
        updated_at: timestamp,
        read_at: status === "read" ? timestamp : extra.read_at,
        resolved_at: terminalStatuses.includes(status) ? timestamp : extra.resolved_at,
        ...extra,
      })
      .where(
        and(
          eq(notifications.project_id, projectId),
          eq(notifications.id, id),
          inArray(notifications.status, liveStatuses),
        ),
      )
      .returning()
      .all();
    return updated ?? null;
  };
  const update = (projectId: string, id: string, input: UpdateInput) => {
    const timestamp = nowTimestamp();
    const [updated] = db
      .update(notifications)
      .set({
        ...input,
        updated_at: timestamp,
        status:
          input.status ??
          (input.snoozed_until === null
            ? sql`case when ${notifications.status} = 'snoozed' then 'open' else ${notifications.status} end`
            : undefined),
      })
      .where(and(eq(notifications.project_id, projectId), eq(notifications.id, id)))
      .returning()
      .all();
    return updated ?? null;
  };
  const resolveByDedupeKey = (projectId: string, dedupeKey: string, status: NotificationStatus = "done") => {
    const timestamp = nowTimestamp();
    return db
      .update(notifications)
      .set({ status, updated_at: timestamp, resolved_at: timestamp })
      .where(
        and(
          eq(notifications.project_id, projectId),
          eq(notifications.dedupe_key, dedupeKey),
          inArray(notifications.status, liveStatuses),
        ),
      )
      .returning()
      .all();
  };
  const wakeDueSnoozed = (nowIso = nowTimestamp()) =>
    db
      .update(notifications)
      .set({ status: "open", snoozed_until: null, updated_at: nowTimestamp() })
      .where(and(eq(notifications.status, "snoozed"), lte(notifications.snoozed_until, nowIso)))
      .returning()
      .all();
  return asyncService({
    ...createNotificationStatusDBService(db),
    create,
    count,
    dismiss: (projectId: string, id: string) => updateStatus(projectId, id, "dismissed"),
    get,
    list,
    markDone: (projectId: string, id: string) => updateStatus(projectId, id, "done"),
    markRead: (projectId: string, id: string) => updateStatus(projectId, id, "read"),
    expire: (projectId: string, id: string) => updateStatus(projectId, id, "expired"),
    resolveByDedupeKey,
    snooze: (projectId: string, id: string, until: string) =>
      updateStatus(projectId, id, "snoozed", { snoozed_until: until }),
    update,
    wakeDueSnoozed,
  });
};
