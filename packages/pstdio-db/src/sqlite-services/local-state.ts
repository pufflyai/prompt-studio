import { and, asc, eq, gt, gte, isNotNull, lt, sql } from "drizzle-orm";
import {
  schedule_cursors as cursors,
  meta,
  device_preferences as preferences,
  projections,
} from "../db/schemas.sqlite";
import { type CoreClient, now } from "./client";

type PreferenceKey = Pick<typeof preferences.$inferInsert, "scope" | "scope_id" | "key"> & {
  extension_id?: string;
  project_id?: string | null;
};
const preferenceCondition = (key: PreferenceKey) =>
  and(
    eq(preferences.scope, key.scope),
    eq(preferences.scope_id, key.scope_id),
    eq(preferences.extension_id, key.extension_id ?? ""),
    eq(preferences.key, key.key),
  );
type PreferenceNamespace = Pick<PreferenceKey, "scope" | "scope_id" | "extension_id">;
const preferenceNamespace = (key: PreferenceNamespace) =>
  JSON.stringify([key.scope, key.scope_id, key.extension_id ?? ""]);
const preferenceBoundary = (after: string | undefined, namespace: string) => {
  if (!after) return undefined;
  try {
    const cursor = JSON.parse(Buffer.from(after, "base64url").toString());
    if (cursor.namespace === namespace && typeof cursor.key === "string") return cursor.key as string;
  } catch {
    /* Invalid cursors must not change the requested namespace. */
  }
  throw new Error("Cursor belongs to another preference namespace or is invalid");
};
const prefixEnd = (prefix: string) => {
  const points = [...prefix].map((point) => point.codePointAt(0)!);
  while (points.length) {
    const point = points.pop()!;
    if (point < 0x10ffff) return String.fromCodePoint(...points, point === 0xd7ff ? 0xe000 : point + 1);
  }
  return undefined;
};
const preferencePrefix = (prefix?: string) => {
  if (!prefix) return undefined;
  const end = prefixEnd(prefix);
  return and(gte(preferences.key, prefix), end === undefined ? undefined : lt(preferences.key, end));
};
const projectPreferenceBoundary = (after: string | undefined, namespace: string) => {
  if (!after) return undefined;
  try {
    const cursor = JSON.parse(Buffer.from(after, "base64url").toString());
    if (
      cursor.namespace === namespace &&
      Array.isArray(cursor.key) &&
      cursor.key.length === 4 &&
      cursor.key.every((part: unknown) => typeof part === "string")
    )
      return cursor.key as [string, string, string, string];
  } catch {
    /* The full project query must match before its composite boundary is used. */
  }
  throw new Error("Cursor belongs to another project preference query or is invalid");
};
export const createSqlitePreferencesService = (db: CoreClient) => ({
  get: (key: PreferenceKey) => db.select().from(preferences).where(preferenceCondition(key)).get() ?? null,
  query(input: PreferenceNamespace & { limit: number; after?: string; afterKey?: string; keyPrefix?: string }) {
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 200)
      throw new Error("Invalid preference page");
    const namespace = JSON.stringify([preferenceNamespace(input), input.keyPrefix ?? null]);
    if (input.after !== undefined && input.afterKey !== undefined)
      throw new Error("Choose one preference page boundary");
    const after = input.afterKey ?? preferenceBoundary(input.after, namespace);
    const rows = db
      .select()
      .from(preferences)
      .where(
        and(
          eq(preferences.scope, input.scope),
          eq(preferences.scope_id, input.scope_id),
          eq(preferences.extension_id, input.extension_id ?? ""),
          after === undefined ? undefined : gt(preferences.key, after),
          preferencePrefix(input.keyPrefix),
        ),
      )
      .orderBy(asc(preferences.key))
      .limit(input.limit + 1)
      .all();
    const page = rows.slice(0, input.limit);
    const last = page.at(-1);
    return {
      rows: page,
      next:
        rows.length > input.limit && last
          ? Buffer.from(JSON.stringify({ namespace, key: last.key })).toString("base64url")
          : null,
    };
  },
  queryProject(input: { projectId: string; extensionId?: string; keyPrefix?: string; limit: number; after?: string }) {
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 200)
      throw new Error("Invalid project preference page");
    const namespace = JSON.stringify(["project", input.projectId, input.extensionId ?? null, input.keyPrefix ?? null]);
    const after = projectPreferenceBoundary(input.after, namespace);
    const rows = db
      .select()
      .from(preferences)
      .where(
        and(
          eq(preferences.project_id, input.projectId),
          input.extensionId === undefined ? undefined : eq(preferences.extension_id, input.extensionId),
          preferencePrefix(input.keyPrefix),
          after
            ? sql`(${preferences.scope}, ${preferences.scope_id}, ${preferences.extension_id}, ${preferences.key}) > (${after[0]}, ${after[1]}, ${after[2]}, ${after[3]})`
            : undefined,
        ),
      )
      .orderBy(preferences.scope, preferences.scope_id, preferences.extension_id, preferences.key)
      .limit(input.limit + 1)
      .all();
    const page = rows.slice(0, input.limit);
    const last = page.at(-1);
    return {
      rows: page,
      next:
        rows.length > input.limit && last
          ? Buffer.from(
              JSON.stringify({ namespace, key: [last.scope, last.scope_id, last.extension_id, last.key] }),
            ).toString("base64url")
          : null,
    };
  },
  usage(extensionId: string, input: { keyPrefix?: string } = {}) {
    const row = db
      .select({
        bytes: sql<number>`coalesce(sum(coalesce(length(cast(${preferences.value} AS blob)), 4)), 0)`,
        entries: sql<number>`count(*)`,
      })
      .from(preferences)
      .where(and(eq(preferences.extension_id, extensionId), preferencePrefix(input.keyPrefix)))
      .get()!;
    return { bytes: Number(row.bytes), entries: Number(row.entries) };
  },
  set: (key: PreferenceKey, value: unknown) =>
    db
      .insert(preferences)
      .values({ ...key, value, updated_at: now() })
      .onConflictDoUpdate({
        target: [preferences.scope, preferences.scope_id, preferences.extension_id, preferences.key],
        set: { value, updated_at: now() },
      })
      .returning()
      .get()!,
  remove: (key: PreferenceKey) => db.delete(preferences).where(preferenceCondition(key)).returning().get() ?? null,
});

export const createSqliteProjectionsService = (db: CoreClient) => ({
  page(input: {
    projectId?: string;
    after?: { projectId: string; itemId: string };
    limit: number;
    pendingOnly?: boolean;
  }) {
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 200)
      throw new Error("Invalid projection page");
    return db
      .select()
      .from(projections)
      .where(
        and(
          input.projectId === undefined ? undefined : eq(projections.project_id, input.projectId),
          input.pendingOnly ? isNotNull(projections.pending_sha256) : undefined,
          input.after
            ? sql`(${projections.project_id}, ${projections.item_id}) > (${input.after.projectId}, ${input.after.itemId})`
            : undefined,
        ),
      )
      .orderBy(projections.project_id, projections.item_id)
      .limit(input.limit)
      .all();
  },
  removeProject(projectId: string) {
    db.delete(projections).where(eq(projections.project_id, projectId)).run();
  },
  get: (projectId: string, itemId: string) =>
    db
      .select()
      .from(projections)
      .where(and(eq(projections.project_id, projectId), eq(projections.item_id, itemId)))
      .get() ?? null,
  put: (input: typeof projections.$inferInsert) =>
    db
      .insert(projections)
      .values(input)
      .onConflictDoUpdate({
        target: [projections.project_id, projections.item_id],
        set: {
          path: input.path,
          root: input.root,
          baseline_sha256: input.baseline_sha256 ?? null,
          pending_sha256: input.pending_sha256 ?? null,
        },
      })
      .returning()
      .get()!,
  remove: (projectId: string, itemId: string) =>
    db
      .delete(projections)
      .where(and(eq(projections.project_id, projectId), eq(projections.item_id, itemId)))
      .returning()
      .get() ?? null,
});

type ScheduleKey = { projectId: string; scheduleId: string };
const scheduleCondition = (key: ScheduleKey) =>
  and(eq(cursors.project_id, key.projectId), eq(cursors.schedule_id, key.scheduleId));
const canonicalOccurrence = (occurrence: string) => {
  const value = Date.parse(occurrence);
  if (!Number.isFinite(value)) throw new Error("Schedule occurrence must be a valid timestamp");
  return new Date(value).toISOString();
};
export const createSqliteScheduleCursorsService = (db: CoreClient) => ({
  get: (projectId: string, scheduleId: string) =>
    db.select().from(cursors).where(scheduleCondition({ projectId, scheduleId })).get() ?? null,
  list: (projectId: string) =>
    db.select().from(cursors).where(eq(cursors.project_id, projectId)).orderBy(cursors.schedule_id).all(),
  claim(input: ScheduleKey & { occurrence: string; status?: typeof cursors.$inferSelect.status }) {
    return db.transaction(
      (tx) => {
        const occurrence = canonicalOccurrence(input.occurrence);
        const existing = tx.select().from(cursors).where(scheduleCondition(input)).get();
        if (existing && existing.occurrence >= occurrence) return false;
        tx.insert(cursors)
          .values({
            project_id: input.projectId,
            schedule_id: input.scheduleId,
            occurrence,
            status: input.status ?? "started",
            at: now(),
          })
          .onConflictDoUpdate({
            target: [cursors.project_id, cursors.schedule_id],
            set: { occurrence, status: input.status ?? "started", at: now() },
          })
          .run();
        return true;
      },
      { behavior: "immediate" },
    );
  },
  finish: (input: ScheduleKey & { occurrence: string; status: typeof cursors.$inferSelect.status }) =>
    !!db
      .update(cursors)
      .set({ status: input.status, at: now() })
      .where(and(scheduleCondition(input), eq(cursors.occurrence, canonicalOccurrence(input.occurrence))))
      .returning()
      .get(),
  remove: (projectId: string, scheduleId?: string) =>
    db
      .delete(cursors)
      .where(and(eq(cursors.project_id, projectId), scheduleId ? eq(cursors.schedule_id, scheduleId) : undefined))
      .returning()
      .all(),
});

export const createSqliteMetaService = (db: CoreClient) => ({
  get: (key: string) => db.select().from(meta).where(eq(meta.key, key)).get()?.value ?? null,
  set: (key: string, value: unknown) =>
    db.insert(meta).values({ key, value }).onConflictDoUpdate({ target: meta.key, set: { value } }).run(),
  remove: (key: string) => db.delete(meta).where(eq(meta.key, key)).run(),
});
