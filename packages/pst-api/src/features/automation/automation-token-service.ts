import { randomBytes } from "node:crypto";
import type { IssueAutomationTokenInput } from "pst-api-contracts";
import { canonicalRuntimeId } from "pst-extensions";
import { apiLogger } from "../../lib/logger";
import { legacyActivityEvents } from "../activity/activity-events";
import {
  type AutomationPolicyDeps,
  AutomationRequestError,
  authenticateAutomationToken,
  digestTokenSecret,
  toTokenRecord,
} from "./automation-policy";

const TOKEN_PREFIX = "pst_at";

export const createAutomationTokenService = (deps: AutomationPolicyDeps) => ({
  listTokens: async (projectId: string) => {
    const { runtime } = await deps.getCommandDeps().extensionRuntimeCatalog.get(projectId);
    return (await deps.automationDBService.listTokens(projectId)).map((row) => ({
      ...toTokenRecord(row)!,
      commandScopes: row.token.command_scopes_json.map((id) => canonicalRuntimeId(runtime, id)),
    }));
  },
  issueToken: async (input: IssueAutomationTokenInput) => {
    const snapshot = await deps.getCommandDeps().extensionRuntimeCatalog.get(input.projectId);
    input = { ...input, commandScopes: input.commandScopes.map((id) => canonicalRuntimeId(snapshot.runtime, id)) };
    const allowed = new Set(
      snapshot.runtime.commands.filter((command) => command.automation).map((command) => command.id),
    );
    const invalidScope = input.commandScopes.find((scope) => !allowed.has(scope));
    if (invalidScope)
      throw new AutomationRequestError(
        "command_not_automation_enabled",
        `Command is not exposed to automation: ${invalidScope}`,
        400,
      );
    const tokenId = crypto.randomUUID();
    const secret = randomBytes(32).toString("base64url");
    const stored = await deps.automationDBService.createToken({
      name: input.name,
      createdBy: "local-user",
      tokenId,
      tokenPrefix: `${TOKEN_PREFIX}_${tokenId}`,
      tokenDigest: digestTokenSecret(secret, randomBytes(16).toString("base64url")),
      projectId: input.projectId,
      commandScopes: [...new Set(input.commandScopes)],
      expiresAt: new Date(Date.now() + input.expiresInSeconds * 1000).toISOString(),
    });
    return { ...toTokenRecord(stored)!, token: `${TOKEN_PREFIX}_${tokenId}_${secret}` };
  },
  auditDeniedRoute: async (rawToken: string | null, path: string) => {
    const auth = await authenticateAutomationToken(deps, rawToken);
    if (deps.experimental) {
      apiLogger.warn(
        { event: "automation.route_denied", project_id: auth.token.project_id, principal_id: auth.principal.id, path },
        "Machine token route denied",
      );
      return;
    }
    await legacyActivityEvents(deps.getCommandDeps()).create({
      projectId: auth.token.project_id,
      resourceType: "automation_principal",
      resourceId: auth.principal.id,
      eventType: "automation.route_denied",
      actorType: "system",
      actorId: auth.principal.id,
      source: "api",
      summary: "Machine token route denied",
      payloadJson: { requestedPath: path },
    });
  },
  revokeToken: async (tokenId: string) => {
    if (!(await deps.automationDBService.revokeToken(tokenId)))
      throw new AutomationRequestError("machine_token_not_found", "Machine token not found.", 404);
  },
});
