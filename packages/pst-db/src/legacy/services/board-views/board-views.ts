import { and, asc, eq, sql } from "drizzle-orm";
import type { DbClient } from "../../../db/connection.pglite";
import { board_views } from "../../../db/schemas.pg";
import { type BoardScope, boardScopeWhere, getBoardDefault, listBoardDefaults } from "./board-defaults";

type ViewInput = Pick<typeof board_views.$inferSelect, "title" | "settings" | "filter" | "sorts">;
const scopeWhere = (_table: typeof board_views, scope: BoardScope) => boardScopeWhere(scope);
const viewWhere = (projectId: string, id: string) => and(eq(board_views.project_id, projectId), eq(board_views.id, id));

export const createBoardViewsDBService = (db: DbClient) => {
  const list = (scope: BoardScope) =>
    db
      .select()
      .from(board_views)
      .where(scopeWhere(board_views, scope))
      .orderBy(asc(board_views.sort_order), asc(board_views.created_at), asc(board_views.id));
  const get = async (projectId: string, id: string) =>
    (await db.select().from(board_views).where(viewWhere(projectId, id)))[0] ?? null;
  const getDefault = (scope: BoardScope) => getBoardDefault(db, scope);
  const create = async (input: BoardScope & ViewInput) => {
    const now = new Date().toISOString();
    return db.transaction(async (tx) => {
      const [order] = await tx
        .select({ last: sql<number>`coalesce(max(${board_views.sort_order}), -1)` })
        .from(board_views)
        .where(scopeWhere(board_views, input));
      const [row] = await tx
        .insert(board_views)
        .values({ ...input, id: crypto.randomUUID(), sort_order: order.last + 1, created_at: now, updated_at: now })
        .returning();
      return row;
    });
  };
  return {
    list,
    get,
    getDefault,
    listDefaults: (projectId?: string, extensionId?: string) => listBoardDefaults(db, projectId, extensionId),
    create,
  };
};
