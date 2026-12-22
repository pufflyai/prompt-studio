import { and, desc, eq, exists, gte, inArray, lt, lte, or, type SQL, sql } from "drizzle-orm";
import { sessionStatusSchema } from "pst-api-contracts";
import type { ExtensionSessionQuery } from "pst-api-contracts/extension-kernel";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { sessions, workspaces } from "../db/schemas.sqlite";
import { sessionColumns } from "./local-columns";
import type { LocalResourceLinks } from "./local-resource-links";

const activityTime = sql<string>`max(coalesce(${sessions.last_request_ended}, ''), coalesce(${sessions.last_request_started}, ''), ${sessions.updated_at}, ${sessions.created_at})`;
const queryOrder = (input: ExtensionSessionQuery) => {
  if (input.orderBy === "lastActivity") return activityTime;
  return input.orderBy === "updated" ? sql<string>`${sessions.updated_at}` : sql<string>`${sessions.created_at}`;
};
export const decodeSessionCursor = (value: string, projectId: string, order: ExtensionSessionQuery["orderBy"]) => {
  try {
    const cursor = JSON.parse(Buffer.from(value, "base64url").toString());
    const timestamp = { created: cursor.createdAt, lastActivity: cursor.activityAt, updated: cursor.updatedAt }[
      order ?? "created"
    ];
    if (
      cursor.projectId === projectId &&
      (cursor.orderBy ?? "created") === (order ?? "created") &&
      typeof timestamp === "string" &&
      Number.isFinite(Date.parse(timestamp)) &&
      typeof cursor.id === "string" &&
      cursor.id.length
    )
      return { timestamp, id: cursor.id as string };
  } catch {
    /* Invalid/foreign cursors restart the page. */
  }
  return null;
};
const conditionsFor = (db: SqliteDbClient, projectId: string, input: ExtensionSessionQuery) => {
  const conditions: Array<SQL | undefined> = [eq(sessions.project_id, projectId)];
  if (!input.includeArchived) conditions.push(eq(sessions.archived, false));
  if (input.status) {
    for (const status of input.status)
      if (!sessionStatusSchema.safeParse(status).success) throw new Error(`Invalid session status: ${status}`);
    conditions.push(inArray(sessions.status, input.status));
  }
  if (input.agent) conditions.push(eq(sessions.agent, input.agent));
  if (input.ids) conditions.push(inArray(sessions.id, input.ids));
  if (input.search) conditions.push(sql`instr(pstdio_lower(${sessions.title}), pstdio_lower(${input.search})) > 0`);
  if (input.createdFrom) conditions.push(gte(sessions.created_at, new Date(input.createdFrom).toISOString()));
  if (input.createdTo) conditions.push(lte(sessions.created_at, new Date(input.createdTo).toISOString()));
  if (input.updatedFrom) conditions.push(gte(sessions.updated_at, new Date(input.updatedFrom).toISOString()));
  if (input.workspaceId)
    conditions.push(
      eq(sessions.workspace_id, input.workspaceId),
      exists(
        db
          .select({ id: workspaces.id })
          .from(workspaces)
          .where(and(eq(workspaces.id, sessions.workspace_id), eq(workspaces.project_id, sessions.project_id))),
      ),
    );
  const cursor = input.cursor ? decodeSessionCursor(input.cursor, projectId, input.orderBy) : null;
  if (cursor)
    conditions.push(
      or(
        lt(queryOrder(input), cursor.timestamp),
        and(eq(queryOrder(input), cursor.timestamp), lt(sessions.id, cursor.id)),
      ),
    );
  return conditions;
};
const selectedWorkspace = sql<
  string | null
>`(SELECT w.id FROM workspaces w WHERE w.id = ${sessions.workspace_id} AND w.project_id = ${sessions.project_id})`.as(
  "workspace_id",
);
const selectRows = (
  db: SqliteDbClient,
  conditions: Array<SQL | undefined>,
  input: ExtensionSessionQuery,
  limit?: number,
) => {
  const query = db
    .select({ ...sessionColumns, workspace_id: selectedWorkspace, activity_at: activityTime.as("activity_at") })
    .from(sessions)
    .where(and(...conditions))
    .orderBy(desc(queryOrder(input)), desc(sessions.id))
    .$dynamic();
  return (limit === undefined ? query : query.limit(limit)).all();
};
type Row = ReturnType<typeof selectRows>[number];
const compareRows = (input: ExtensionSessionQuery, a: Row, b: Row) => {
  let first = a.created_at;
  let second = b.created_at;
  if (input.orderBy === "updated") {
    first = a.updated_at;
    second = b.updated_at;
  }
  if (input.orderBy === "lastActivity") {
    first = a.activity_at;
    second = b.activity_at;
  }
  return (
    Buffer.compare(Buffer.from(second), Buffer.from(first)) || Buffer.compare(Buffer.from(b.id), Buffer.from(a.id))
  );
};
const retainPage = (retained: Map<string, Row>, page: Row[], input: ExtensionSessionQuery, maximum?: number) => {
  for (const row of page) retained.set(row.id, row);
  if (maximum === undefined) return;
  const keep = [...retained.values()].sort((a, b) => compareRows(input, a, b)).slice(0, maximum);
  retained.clear();
  for (const row of keep) retained.set(row.id, row);
};
export const encodeSessionCursor = (
  projectId: string,
  input: ExtensionSessionQuery,
  row: Pick<Row, "id" | "created_at" | "updated_at" | "activity_at">,
) => {
  const order = input.orderBy ?? "created";
  const timestampKey = { created: "createdAt", lastActivity: "activityAt", updated: "updatedAt" }[order];
  let timestamp = row.created_at;
  if (order === "lastActivity") timestamp = row.activity_at;
  if (order === "updated") timestamp = row.updated_at;
  return Buffer.from(
    JSON.stringify({
      projectId,
      id: row.id,
      ...(input.orderBy ? { orderBy: input.orderBy } : {}),
      [timestampKey]: timestamp,
    }),
  ).toString("base64url");
};
const relatedRows = async (
  db: SqliteDbClient,
  projectId: string,
  input: ExtensionSessionQuery,
  conditions: Array<SQL | undefined>,
  related: LocalResourceLinks["relatedLocalIds"],
  maximum: number | undefined,
) => {
  const retained = new Map<string, Row>();
  const kinds = input.includeWorkspaceAnchors ? (["session", "workspace"] as const) : (["session"] as const);
  for (const kind of kinds) {
    let after: string | undefined;
    do {
      const page = await related(kind, projectId, input.anchor!, {
        limit: 200,
        after,
        direction: input.includeWorkspaceAnchors ? "both" : "outgoing",
      });
      if (page.ids.length) {
        const field = kind === "session" ? sessions.id : sessions.workspace_id;
        retainPage(retained, selectRows(db, [...conditions, inArray(field, page.ids)], input, maximum), input, maximum);
      }
      if (page.next && page.next === after) throw new Error("Related resource page did not advance");
      after = page.next ?? undefined;
    } while (after);
  }
  return [...retained.values()].sort((a, b) => compareRows(input, a, b));
};

// Local SQL stays bounded; item-side references are read in indexed pages from their owning records file.
export const createLocalSessionQuery =
  (db: SqliteDbClient, related?: LocalResourceLinks["relatedLocalIds"]) =>
  async (
    projectId: string,
    input: ExtensionSessionQuery = {},
    options: { unpaged?: boolean; includeIncomingAnchors?: boolean } = {},
  ) => {
    const limit = Number.isFinite(input.limit) ? Math.max(1, Math.min(200, Math.trunc(input.limit!))) : 50;
    const maximum = options.unpaged ? undefined : limit + 1;
    const conditions = conditionsFor(db, projectId, input);
    if (input.anchor && !related) throw new Error("Records resource links are required for an anchored session query");
    let result: Row[];
    if (input.anchor?.projectId && input.anchor.projectId !== projectId) result = [];
    else if (input.anchor) result = await relatedRows(db, projectId, input, conditions, related!, maximum);
    else result = selectRows(db, conditions, input, maximum);
    const hasMore = maximum !== undefined && result.length > limit;
    const rows = hasMore ? result.slice(0, limit) : result;
    const last = rows.at(-1);
    const nextCursor = hasMore && last ? encodeSessionCursor(projectId, input, last) : null;
    return { rows, nextCursor };
  };
