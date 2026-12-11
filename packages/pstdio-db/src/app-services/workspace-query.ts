import { and, asc, eq, gt, inArray, isNull } from "drizzle-orm";
import type { WorkspaceQuery } from "pstdio-api-contracts";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { workspaces } from "../db/schemas.sqlite";
import { workspaceColumns } from "./local-columns";
import type { LocalResourceLinks } from "./local-resource-links";
import { pageBoundary, pageLimit, queryPage } from "./query-page";

const rowsFor = (db: SqliteDbClient, projectId: string, limit: number, boundary: string | null, ids?: string[]) =>
  db
    .select(workspaceColumns)
    .from(workspaces)
    .where(
      and(
        eq(workspaces.project_id, projectId),
        eq(workspaces.archived, false),
        isNull(workspaces.deleted_at),
        boundary ? gt(workspaces.id, boundary) : undefined,
        ids ? inArray(workspaces.id, ids) : undefined,
      ),
    )
    .orderBy(asc(workspaces.id))
    .limit(limit + 1)
    .all();
type Row = ReturnType<typeof rowsFor>[number];
const retain = (stored: Map<string, Row>, page: Row[], limit: number) => {
  for (const row of page) stored.set(row.id, row);
  const kept = [...stored.values()]
    .sort((a, b) => Buffer.compare(Buffer.from(a.id), Buffer.from(b.id)))
    .slice(0, limit + 1);
  stored.clear();
  for (const row of kept) stored.set(row.id, row);
};
const rowsForAnchors = async (
  db: SqliteDbClient,
  projectId: string,
  input: WorkspaceQuery,
  boundary: string | null,
  limit: number,
  related: LocalResourceLinks["relatedLocalIds"],
) => {
  const stored = new Map<string, Row>();
  for (const anchor of input.anchors ?? []) {
    if (anchor.projectId && anchor.projectId !== projectId) continue;
    let after: string | undefined;
    do {
      const page = await related("workspace", projectId, anchor, { limit: 200, after, direction: "both" });
      if (page.ids.length) retain(stored, rowsFor(db, projectId, limit, boundary, page.ids), limit);
      if (page.next && page.next === after) throw new Error("Related resource page did not advance");
      after = page.next ?? undefined;
    } while (after);
  }
  return [...stored.values()].sort((a, b) => Buffer.compare(Buffer.from(a.id), Buffer.from(b.id)));
};
export const createLocalWorkspaceQuery =
  (db: SqliteDbClient, related?: LocalResourceLinks["relatedLocalIds"]) =>
  async (projectId: string, input: WorkspaceQuery = {}) => {
    const scope = `workspaces:${projectId}`;
    const limit = pageLimit(input);
    const boundary = pageBoundary(input.cursor, scope);
    if (input.anchors !== undefined && !related)
      throw new Error("Records resource links are required for an anchored workspace query");
    const rows =
      input.anchors === undefined
        ? rowsFor(db, projectId, limit, boundary)
        : await rowsForAnchors(db, projectId, input, boundary, limit, related!);
    return queryPage(rows, limit, scope);
  };
