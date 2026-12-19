import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import { notifications } from "../db/schemas.sqlite";

export type NotificationRow = typeof notifications.$inferSelect;
export type NotificationStatus = "open" | "read" | "snoozed" | "done" | "dismissed" | "expired";
type NotificationPriority = "low" | "normal" | "high" | "urgent";

type CursorPayload = {
  updatedAt: string;
  id: string;
};

export type CreateInput = {
  project_id: string;
  source: string;
  origin: string;
  source_extension_id?: string | null;
  actor_type?: string | null;
  actor_id?: string | null;
  title: string;
  body?: string | null;
  kind: string;
  priority?: NotificationPriority;
  status?: NotificationStatus;
  target_json?: Record<string, unknown> | null;
  related_json?: unknown[];
  actions_json?: unknown[];
  metadata_json?: Record<string, unknown> | null;
  dedupe_key?: string | null;
  snoozed_until?: string | null;
  expires_at?: string | null;
  terminalCooldownMs?: number;
};

export type ListInput = {
  project_id: string;
  status?: NotificationStatus | NotificationStatus[];
  priority?: NotificationPriority | NotificationPriority[];
  source_extension_id?: string;
  resource_type?: string;
  resource_id?: string;
  cursor?: string;
  limit?: number;
};

export type UpdateInput = {
  status?: Exclude<NotificationStatus, "open" | "expired">;
  priority?: NotificationPriority;
  snoozed_until?: string | null;
  metadata_json?: Record<string, unknown> | null;
};

export const liveStatuses: NotificationStatus[] = ["open", "read", "snoozed"];
export const terminalStatuses: NotificationStatus[] = ["done", "dismissed", "expired"];
export const defaultTerminalCooldownMs = 30_000;

export const nowTimestamp = () => new Date().toISOString();

const decodeCursor = (value: string) => {
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf-8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const { updatedAt, id } = parsed as Partial<CursorPayload>;
    if (typeof updatedAt !== "string" || typeof id !== "string") return null;
    return { updatedAt, id };
  } catch {
    return null;
  }
};

export const encodeCursor = (value: CursorPayload) => Buffer.from(JSON.stringify(value), "utf-8").toString("base64url");

export const resolveLimit = (value?: number) => {
  if (value == null || !Number.isFinite(value)) return 50;
  return Math.max(1, Math.min(Math.trunc(value), 200));
};

const asArray = <TValue>(value: TValue | TValue[] | undefined, fallback?: TValue[]) => {
  if (Array.isArray(value)) return value;
  if (value !== undefined) return [value];
  return fallback ?? [];
};

export const isWithinCooldown = (row: NotificationRow, now: string, cooldownMs: number) => {
  const updatedAt = Date.parse(row.updated_at);
  const nowMs = Date.parse(now);
  if (!Number.isFinite(updatedAt) || !Number.isFinite(nowMs)) return false;
  return nowMs - updatedAt <= cooldownMs;
};

export const buildListConditions = (input: ListInput) => {
  const conditions = [eq(notifications.project_id, input.project_id)];
  const statuses = asArray<NotificationStatus>(input.status, ["open"]);
  const priorities = asArray<NotificationPriority>(input.priority);

  if (statuses.length === 1) conditions.push(eq(notifications.status, statuses[0]));
  if (statuses.length > 1) conditions.push(inArray(notifications.status, statuses));
  if (priorities.length === 1) conditions.push(eq(notifications.priority, priorities[0]));
  if (priorities.length > 1) conditions.push(inArray(notifications.priority, priorities));
  if (input.source_extension_id) conditions.push(eq(notifications.source_extension_id, input.source_extension_id));
  if (input.resource_type) {
    conditions.push(sql`${notifications.target_json}->>'type' = ${input.resource_type}`);
  }
  if (input.resource_id) {
    conditions.push(sql`${notifications.target_json}->>'id' = ${input.resource_id}`);
  }
  if (input.cursor) {
    const cursor = decodeCursor(input.cursor);
    if (cursor) {
      conditions.push(
        or(
          lt(notifications.updated_at, cursor.updatedAt),
          and(eq(notifications.updated_at, cursor.updatedAt), lt(notifications.id, cursor.id)),
        )!,
      );
    }
  }

  return conditions;
};

const initialStatus = (input: CreateInput) => input.status ?? (input.snoozed_until ? "snoozed" : "open");

export const createNotificationRow = (input: CreateInput, timestamp: string): NotificationRow => {
  const status = initialStatus(input);

  return {
    id: crypto.randomUUID(),
    project_id: input.project_id,
    source: input.source,
    origin: input.origin,
    source_extension_id: input.source_extension_id ?? null,
    actor_type: input.actor_type ?? null,
    actor_id: input.actor_id ?? null,
    title: input.title,
    body: input.body ?? null,
    kind: input.kind,
    priority: input.priority ?? "normal",
    status,
    target_json: input.target_json ?? null,
    related_json: input.related_json ?? [],
    actions_json: input.actions_json ?? [],
    metadata_json: input.metadata_json ?? null,
    dedupe_key: input.dedupe_key ?? null,
    created_at: timestamp,
    updated_at: timestamp,
    read_at: status === "read" ? timestamp : null,
    resolved_at: terminalStatuses.includes(status) ? timestamp : null,
    snoozed_until: input.snoozed_until ?? null,
    expires_at: input.expires_at ?? null,
  };
};
