import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { workspaces } from "../db/schemas.sqlite";
import { type CoreClient, now } from "./client";

type CreateWorkspace = Pick<typeof workspaces.$inferInsert, "project_id" | "name" | "workspace_shorthand"> &
  Partial<
    Omit<typeof workspaces.$inferInsert, "project_id" | "name" | "workspace_shorthand" | "created_at" | "updated_at">
  >;

export const createSqliteWorkspacesService = (db: CoreClient) => ({
  get: (id: string) => db.select().from(workspaces).where(eq(workspaces.id, id)).get() ?? null,
  list: (projectId: string) =>
    db
      .select()
      .from(workspaces)
      .where(and(eq(workspaces.project_id, projectId), eq(workspaces.archived, false), isNull(workspaces.deleted_at)))
      .orderBy(workspaces.created_at)
      .all(),
  page: (projectId: string, after?: string, limit = 50) =>
    db
      .select()
      .from(workspaces)
      .where(
        and(
          eq(workspaces.project_id, projectId),
          isNull(workspaces.deleted_at),
          after ? gt(workspaces.id, after) : undefined,
        ),
      )
      .orderBy(asc(workspaces.id))
      .limit(Math.max(1, Math.min(200, limit)))
      .all(),
  create(input: CreateWorkspace) {
    if (!input.name.trim()) throw new Error("Workspace name is required");
    const stamp = now();
    return db
      .insert(workspaces)
      .values({ ...input, id: input.id ?? crypto.randomUUID(), created_at: stamp, updated_at: stamp })
      .returning()
      .get()!;
  },
  update: (id: string, input: Partial<Omit<typeof workspaces.$inferInsert, "id" | "project_id" | "created_at">>) =>
    db
      .update(workspaces)
      .set({ ...input, updated_at: now() })
      .where(and(eq(workspaces.id, id), isNull(workspaces.deleted_at)))
      .returning()
      .get() ?? null,
  remove: (id: string) =>
    !!db
      .update(workspaces)
      .set({ deleted_at: now(), updated_at: now() })
      .where(and(eq(workspaces.id, id), isNull(workspaces.deleted_at)))
      .returning({ id: workspaces.id })
      .get(),
});
