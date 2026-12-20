import { and, eq, sql } from "drizzle-orm";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { device_preferences as preferences, automation_tokens as tokens } from "../db/schemas.sqlite";
import { createSqliteAutomationTokensService } from "../sqlite-services/automation-tokens";
import { createSqlitePreferencesService } from "../sqlite-services/local-state";

const withOwner = (token: typeof tokens.$inferSelect, releasedOwner?: unknown) => ({
  token,
  principal: {
    id: typeof releasedOwner === "string" ? releasedOwner : `token:${token.id}`,
    name: token.name,
    created_by: token.created_by,
    disabled_at: null,
  },
});
export const createSqliteAutomationTokensAppService = (db: SqliteDbClient) => {
  const local = createSqliteAutomationTokensService(db);
  const device = createSqlitePreferencesService(db);
  const owners = () =>
    db
      .select({ token: tokens, owner: preferences.value })
      .from(tokens)
      .leftJoin(
        preferences,
        and(
          eq(preferences.scope, "project"),
          eq(preferences.scope_id, tokens.project_id),
          eq(preferences.project_id, tokens.project_id),
          eq(preferences.extension_id, ""),
          eq(preferences.key, sql`'automation-token-owner:' || ${tokens.id}`),
        ),
      );
  return {
    getExtensionPrincipal: async ({ projectId, extensionId }: { projectId: string; extensionId: string }) => {
      const disabled = device.get({
        scope: "project",
        scope_id: projectId,
        extension_id: canonicalExtensionId(extensionId),
        key: "automation-disabled",
      });
      return {
        id: `extension:${extensionId}`,
        name: extensionId,
        created_by: "extension",
        disabled_at: disabled ? String(disabled.value) : null,
      };
    },
    createToken: async (input: {
      name: string;
      createdBy: string;
      tokenId: string;
      tokenPrefix: string;
      tokenDigest: string;
      projectId: string;
      commandScopes: string[];
      expiresAt: string;
    }) =>
      withOwner(
        local.create({
          id: input.tokenId,
          name: input.name,
          created_by: input.createdBy,
          token_prefix: input.tokenPrefix,
          token_digest: input.tokenDigest,
          project_id: input.projectId,
          command_scopes_json: input.commandScopes,
          expires_at: input.expiresAt,
        }),
      ),
    getToken: async (id: string) => {
      const row = owners().where(eq(tokens.id, id)).get();
      return row ? withOwner(row.token, row.owner) : null;
    },
    listTokens: async (projectId: string) =>
      owners()
        .where(eq(tokens.project_id, projectId))
        .orderBy(tokens.created_at)
        .all()
        .map((row) => withOwner(row.token, row.owner)),
    markTokenUsed: async (id: string) => {
      db.update(tokens).set({ last_used_at: new Date().toISOString() }).where(eq(tokens.id, id)).run();
    },
    revokeToken: async (id: string) => local.revoke(id) ?? local.get(id),
  };
};
