import { and, asc, eq, gt, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { SavedExtensionSignIn } from "pstdio-api-contracts";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { credentials } from "../db/schemas.sqlite";
import { createSqliteCredentialsService, type SqliteCredentialKey } from "../sqlite-services/credentials";
import { asyncService } from "./async-service";
export type CredentialKey = SqliteCredentialKey;
export const credentialProvider = (url: string) => new URL(url).origin;
const globalPrefix = "global:";
const sharedPrefix = "shared:";
const sharedSlot = (key: CredentialKey) => `${sharedPrefix}${key.contributionId}:`;
export const globalCredentialKey = (key: CredentialKey) => ({
  ...key,
  projectId: null,
  contributionId: globalPrefix + key.contributionId,
});
export const sharedCredentialKey = (key: CredentialKey, provider: string) => ({
  ...key,
  projectId: null,
  contributionId: sharedSlot(key) + provider,
});
export const createSqliteCredentialOperations = (db: SqliteDbClient) => {
  const local = createSqliteCredentialsService(db);
  return {
    get: local.get,
    getShared: (key: CredentialKey, provider: string) => local.get(sharedCredentialKey(key, provider)),
    listSavedSignIns() {
      const rows = db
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
              sql`substr(${credentials.contribution_id}, 1, ${globalPrefix.length}) = ${globalPrefix}`,
              sql`substr(${credentials.contribution_id}, 1, ${sharedPrefix.length}) = ${sharedPrefix}`,
            ),
          ),
        )
        .orderBy(asc(credentials.extension_id), asc(credentials.contribution_id))
        .all();
      return rows.flatMap<SavedExtensionSignIn>(({ extensionId, slot, origin }) => {
        if (!URL.canParse(origin) || credentialProvider(origin) !== origin) return [];
        if (slot.startsWith(globalPrefix))
          return [{ extensionId, origin, connectionId: slot.slice(globalPrefix.length), signInScope: "global" }];
        const suffix = `:${origin}`;
        return slot.endsWith(suffix)
          ? [
              {
                extensionId,
                origin,
                connectionId: slot.slice(sharedPrefix.length, -suffix.length),
                signInScope: "shared",
              },
            ]
          : [];
      });
    },
    sharedOriginCandidates: (key: CredentialKey) =>
      db
        .select({ provider: credentials.provider })
        .from(credentials)
        .where(
          and(
            eq(credentials.extension_id, key.extensionId),
            isNull(credentials.project_id),
            eq(credentials.contribution_id, sql`${sharedSlot(key)} || ${credentials.provider}`),
          ),
        )
        .limit(2)
        .all()
        .map(({ provider }) => provider),
    resolve(key: CredentialKey, provider: string) {
      const row = local.get(key) ?? (key.projectId === null ? null : local.get(sharedCredentialKey(key, provider)));
      if (!row || row.provider !== provider || (row.expires_at && Date.parse(row.expires_at) <= Date.now()))
        return null;
      return row;
    },
    upsert: local.upsert,
    remove: local.remove,
    isReferenced: local.isReferenced,
    projectRefs: (projectId: string) =>
      db
        .select({ ref: credentials.secret_ref })
        .from(credentials)
        .where(eq(credentials.project_id, projectId))
        .all()
        .map(({ ref }) => ref),
    removeProjectExtension: (projectId: string, extensionId: string) =>
      db
        .delete(credentials)
        .where(and(eq(credentials.project_id, projectId), eq(credentials.extension_id, extensionId)))
        .returning({ ref: credentials.secret_ref })
        .all()
        .map(({ ref }) => ref),
  };
};
export const createSqliteCredentialsAppService = (db: SqliteDbClient) => ({
  ...asyncService(createSqliteCredentialOperations(db)),
  async *projectOwners() {
    let cursor: { projectId: string; extensionId: string } | undefined;
    while (true) {
      const rows = db
        .selectDistinct({ projectId: credentials.project_id, extensionId: credentials.extension_id })
        .from(credentials)
        .where(
          and(
            isNotNull(credentials.project_id),
            cursor
              ? or(
                  gt(credentials.project_id, cursor.projectId),
                  and(eq(credentials.project_id, cursor.projectId), gt(credentials.extension_id, cursor.extensionId)),
                )
              : undefined,
          ),
        )
        .orderBy(asc(credentials.project_id), asc(credentials.extension_id))
        .limit(200)
        .all();
      for (const row of rows) yield { projectId: row.projectId!, extensionId: row.extensionId };
      if (rows.length < 200) return;
      const last = rows.at(-1)!;
      cursor = { projectId: last.projectId!, extensionId: last.extensionId };
    }
  },
});
