import { and, asc, eq, gt, isNull, placeholder } from "drizzle-orm";
import { projects } from "../db/schemas.sqlite";
import { type CoreClient, now } from "./client";
import { deriveShorthand } from "./derive-shorthand";
import { dropProjectHistoryChanges } from "./history-changes";
import { dropProjectResourceRemovals } from "./resource-removals";

export const createSqliteProjectsService = (db: CoreClient) => {
  const activeProject = db
    .select()
    .from(projects)
    .where(and(eq(projects.id, placeholder("id")), isNull(projects.deleted_at)))
    .prepare();
  const get = (id: string) => activeProject.get({ id }) ?? null;
  return {
    get,
    list: () => db.select().from(projects).where(isNull(projects.deleted_at)).orderBy(projects.created_at).all(),
    page: (after?: string, limit = 50) =>
      db
        .select()
        .from(projects)
        .where(and(isNull(projects.deleted_at), after ? gt(projects.id, after) : undefined))
        .orderBy(asc(projects.id))
        .limit(Math.max(1, Math.min(200, limit)))
        .all(),
    create(input: { id?: string; name: string; shorthand?: string }) {
      const stamp = now();
      return db
        .insert(projects)
        .values({
          id: input.id ?? crypto.randomUUID(),
          name: input.name,
          shorthand: input.shorthand ?? deriveShorthand(input.name),
          created_at: stamp,
          updated_at: stamp,
        })
        .returning()
        .get()!;
    },
    update: (
      id: string,
      input: Partial<
        Pick<typeof projects.$inferInsert, "name" | "default_agent_id" | "default_agent_model" | "startup_script">
      >,
    ) =>
      db
        .update(projects)
        .set({ ...input, updated_at: now() })
        .where(and(eq(projects.id, id), isNull(projects.deleted_at)))
        .returning()
        .get() ?? null,
    remove: (id: string) =>
      db.transaction(
        (tx) => {
          const removed = tx
            .update(projects)
            .set({ deleted_at: now(), updated_at: now() })
            .where(and(eq(projects.id, id), isNull(projects.deleted_at)))
            .returning({ id: projects.id })
            .get();
          if (removed) {
            dropProjectHistoryChanges(tx, id);
            dropProjectResourceRemovals(tx, id);
          }
          return !!removed;
        },
        { behavior: "immediate" },
      ),
    hardDelete: (id: string) =>
      db.transaction(
        (tx) => {
          const removed = tx.delete(projects).where(eq(projects.id, id)).returning({ id: projects.id }).get();
          if (removed) {
            dropProjectHistoryChanges(tx, id);
            dropProjectResourceRemovals(tx, id);
          }
          return !!removed;
        },
        { behavior: "immediate" },
      ),
  };
};
