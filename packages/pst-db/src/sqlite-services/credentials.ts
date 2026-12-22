import { and, eq, isNull } from "drizzle-orm";
import { credentials } from "../db/schemas.sqlite";
import { type CoreClient, now } from "./client";

export interface SqliteCredentialKey {
  projectId: string | null;
  extensionId: string;
  contributionId: string;
}
const condition = (key: SqliteCredentialKey) =>
  and(
    eq(credentials.extension_id, key.extensionId),
    eq(credentials.contribution_id, key.contributionId),
    key.projectId === null ? isNull(credentials.project_id) : eq(credentials.project_id, key.projectId),
  );
type NewCredential = SqliteCredentialKey & {
  provider: string;
  authType: "bearer" | "header" | "oauth";
  scopes?: string[];
  expiresAt?: string | null;
  authHeaderName?: string | null;
  secretRef: string;
};

export const createSqliteCredentialsService = (db: CoreClient) => ({
  get: (key: SqliteCredentialKey) => db.select().from(credentials).where(condition(key)).get() ?? null,
  list: (projectId: string | null) =>
    db
      .select()
      .from(credentials)
      .where(projectId === null ? isNull(credentials.project_id) : eq(credentials.project_id, projectId))
      .all(),
  upsert(input: NewCredential) {
    return db.transaction(
      (tx) => {
        const existing = tx.select().from(credentials).where(condition(input)).get();
        const stamp = now();
        const values = {
          provider: input.provider,
          auth_type: input.authType,
          auth_header_name: input.authHeaderName ?? null,
          scopes: input.scopes ?? [],
          secret_ref: input.secretRef,
          expires_at: input.expiresAt ?? null,
          updated_at: stamp,
          last_check: null,
        };
        if (existing)
          return tx.update(credentials).set(values).where(eq(credentials.id, existing.id)).returning().get()!;
        return tx
          .insert(credentials)
          .values({
            ...values,
            id: crypto.randomUUID(),
            project_id: input.projectId,
            extension_id: input.extensionId,
            contribution_id: input.contributionId,
            created_at: stamp,
          })
          .returning()
          .get()!;
      },
      { behavior: "immediate" },
    );
  },
  remove: (key: SqliteCredentialKey) => db.delete(credentials).where(condition(key)).returning().get() ?? null,
  isReferenced: (secretRef: string) =>
    !!db.select({ id: credentials.id }).from(credentials).where(eq(credentials.secret_ref, secretRef)).limit(1).get(),
  recordCheck: (id: string, secretRef: string, check: typeof credentials.$inferSelect.last_check) =>
    db
      .update(credentials)
      .set({ last_check: check, updated_at: now() })
      .where(and(eq(credentials.id, id), eq(credentials.secret_ref, secretRef)))
      .returning()
      .get() ?? null,
});
