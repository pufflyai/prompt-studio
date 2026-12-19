import { and, eq, isNull } from "drizzle-orm";
import { automation_tokens as tokens } from "../db/schemas.sqlite";
import { type CoreClient, now } from "./client";

export const createSqliteAutomationTokensService = (db: CoreClient) => ({
  create: (input: Omit<typeof tokens.$inferInsert, "created_at">) =>
    db
      .insert(tokens)
      .values({ ...input, created_at: now() })
      .returning()
      .get()!,
  get: (id: string) => db.select().from(tokens).where(eq(tokens.id, id)).get() ?? null,
  getByPrefix: (prefix: string) => db.select().from(tokens).where(eq(tokens.token_prefix, prefix)).get() ?? null,
  list: (projectId: string) =>
    db.select().from(tokens).where(eq(tokens.project_id, projectId)).orderBy(tokens.created_at).all(),
  markUsed: (id: string) =>
    db.update(tokens).set({ last_used_at: now() }).where(eq(tokens.id, id)).returning().get() ?? null,
  revoke: (id: string) =>
    db
      .update(tokens)
      .set({ revoked_at: now() })
      .where(and(eq(tokens.id, id), isNull(tokens.revoked_at)))
      .returning()
      .get() ?? null,
  remove: (id: string) => db.delete(tokens).where(eq(tokens.id, id)).returning().get() ?? null,
});
