import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import type { SavedExtensionSignIn } from "pst-api-contracts";
import type { DbClient } from "../../../db/connection.pglite";
import { credentials } from "../../../db/schemas/credentials";
export interface CredentialKey {
  extensionId: string;
  contributionId: string;
  projectId: string | null;
}
type Client = Pick<DbClient, "select" | "selectDistinct" | "insert" | "delete" | "update">;
const where = (key: CredentialKey) =>
  and(
    eq(credentials.extension_id, key.extensionId),
    eq(credentials.contribution_id, key.contributionId),
    key.projectId === null ? isNull(credentials.project_id) : eq(credentials.project_id, key.projectId),
  );
export const credentialProvider = (baseUrl: string) => new URL(baseUrl).origin;
const globalPrefix = "global:";
const sharedPrefix = "shared:";
const sharedCredentialPrefix = (key: CredentialKey) => `${sharedPrefix}${key.contributionId}:`;
export const globalCredentialKey = (key: CredentialKey) => ({
  ...key,
  projectId: null,
  contributionId: globalPrefix + key.contributionId,
});
const sharedCredentialKey = (key: CredentialKey, provider: string) => ({
  ...key,
  projectId: null,
  contributionId: sharedCredentialPrefix(key) + provider,
});
export const createExtensionCredentialsDBService = (db: Client) => {
  const get = async (key: CredentialKey) => (await db.select().from(credentials).where(where(key)))[0] ?? null;
  return {
    get,
    async listSavedSignIns() {
      const rows = await db
        .select({
          extensionId: credentials.extension_id,
          slot: credentials.contribution_id,
          origin: credentials.provider,
        })
        .from(credentials)
        .where(
          and(
            isNull(credentials.project_id),
            or(
              sql`starts_with(${credentials.contribution_id}, ${globalPrefix})`,
              sql`starts_with(${credentials.contribution_id}, ${sharedPrefix})`,
            ),
          ),
        )
        .orderBy(asc(credentials.extension_id), asc(credentials.contribution_id));
      return rows.flatMap<SavedExtensionSignIn>(({ extensionId, slot, origin }) => {
        if (!URL.canParse(origin) || credentialProvider(origin) !== origin) return [];
        const suffix = `:${origin}`;
        if (slot.startsWith(globalPrefix)) {
          return [{ extensionId, origin, connectionId: slot.slice(globalPrefix.length), signInScope: "global" }];
        }
        if (!slot.endsWith(suffix)) return [];
        return [
          { extensionId, origin, connectionId: slot.slice(sharedPrefix.length, -suffix.length), signInScope: "shared" },
        ];
      });
    },
    async resolve(key: CredentialKey, provider: string) {
      const row = (await get(key)) ?? (key.projectId === null ? null : await get(sharedCredentialKey(key, provider)));
      if (!row || row.provider !== provider || (row.expires_at && Date.parse(row.expires_at) <= Date.now()))
        return null;
      return row;
    },
    async upsert(
      input: CredentialKey & {
        provider: string;
        authType: "bearer" | "header" | "oauth";
        scopes?: string[];
        expiresAt?: string | null;
        authHeaderName?: string | null;
        secretRef: string;
      },
    ) {
      const stamp = new Date().toISOString();
      const values = {
        provider: input.provider,
        auth_type: input.authType,
        auth_header_name: input.authHeaderName ?? null,
        secret_ref: input.secretRef,
        updated_at: stamp,
        expires_at: input.expiresAt ?? null,
        scopes: input.scopes ?? [],
      };
      const [row] = await db
        .insert(credentials)
        .values({
          ...values,
          id: crypto.randomUUID(),
          project_id: input.projectId,
          extension_id: input.extensionId,
          contribution_id: input.contributionId,
          created_at: stamp,
        })
        .onConflictDoUpdate({
          ...{ target: [credentials.extension_id, credentials.contribution_id, credentials.project_id] },
          set: values,
        })
        .returning();
      return row!;
    },
    async remove(key: CredentialKey) {
      return (await db.delete(credentials).where(where(key)).returning())[0] ?? null;
    },
    async isReferenced(secretRef: string) {
      return (
        (
          await db
            .select({ id: credentials.id })
            .from(credentials)
            .where(eq(credentials.secret_ref, secretRef))
            .limit(1)
        ).length > 0
      );
    },
  };
};
