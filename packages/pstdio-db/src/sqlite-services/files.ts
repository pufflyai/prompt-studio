import { and, eq, isNotNull, sql } from "drizzle-orm";
import { files, sessions, workspaces } from "../db/schemas.sqlite";
import { type CoreClient, now } from "./client";

type NewFile = Pick<
  typeof files.$inferInsert,
  "project_id" | "file_name" | "file_kind" | "storage_path" | "size_bytes"
> &
  Partial<
    Omit<
      typeof files.$inferInsert,
      "project_id" | "file_name" | "file_kind" | "storage_path" | "size_bytes" | "created_at" | "updated_at"
    >
  >;

export const createSqliteFilesService = (db: CoreClient) => ({
  get: (id: string) => db.select().from(files).where(eq(files.id, id)).get() ?? null,
  list: (projectId: string) =>
    db.select().from(files).where(eq(files.project_id, projectId)).orderBy(files.created_at).all(),
  insert(input: NewFile) {
    const stamp = now();
    return db
      .insert(files)
      .values({ owner: "pstdio", ...input, id: input.id ?? crypto.randomUUID(), created_at: stamp, updated_at: stamp })
      .returning()
      .get()!;
  },
  updateMetadata: (id: string, input: { size_bytes: number; hash: string }) =>
    db
      .update(files)
      .set({ ...input, updated_at: now() })
      .where(eq(files.id, id))
      .returning()
      .get() ?? null,
  remove(id: string) {
    return db.transaction(
      (tx) => {
        const file = tx.select().from(files).where(eq(files.id, id)).get();
        if (!file) return null;
        const session = tx
          .select({ id: sessions.id })
          .from(sessions)
          .where(eq(sessions.session_file_id, id))
          .limit(1)
          .get();
        const workspace = tx
          .select({ id: workspaces.id })
          .from(workspaces)
          .where(eq(workspaces.startup_log_file_id, id))
          .limit(1)
          .get();
        if (session || workspace) throw new Error("File is in use by a session or workspace");
        return tx.delete(files).where(eq(files.id, id)).returning().get()!;
      },
      { behavior: "immediate" },
    );
  },
  // Removing an extension's local file metadata never removes another extension's rows.
  removeOwner: (projectId: string, owner: string) =>
    db
      .delete(files)
      .where(
        and(
          eq(files.project_id, projectId),
          eq(files.owner, owner),
          isNotNull(files.path),
          sql`NOT EXISTS (SELECT 1 FROM sessions WHERE session_file_id = ${files.id}) AND NOT EXISTS (SELECT 1 FROM workspaces WHERE startup_log_file_id = ${files.id})`,
        ),
      )
      .returning()
      .all(),
});
