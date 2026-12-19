import { eq } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { automation_tokens as tokens } from "../db/schemas.sqlite";
import { createSqliteAutomationTokensService } from "../sqlite-services/automation-tokens";

const withOwner = (token: typeof tokens.$inferSelect) => ({
  token,
  principal: { id: `token:${token.id}`, name: token.name, created_by: token.created_by, disabled_at: null },
});
export const createSqliteAutomationTokensAppService = (db: SqliteDbClient) => {
  const local = createSqliteAutomationTokensService(db);
  return {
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
      const row = local.get(id);
      return row ? withOwner(row) : null;
    },
    listTokens: async (projectId: string) => local.list(projectId).map(withOwner),
    markTokenUsed: async (id: string) => {
      db.update(tokens).set({ last_used_at: new Date().toISOString() }).where(eq(tokens.id, id)).run();
    },
    revokeToken: async (id: string) => local.revoke(id) ?? local.get(id),
  };
};
