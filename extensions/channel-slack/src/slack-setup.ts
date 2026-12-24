import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { slackTeamId, slackTokenVariable } from "./gateway-protocol";
import { credentialRejected, errorCode, platformError } from "./slack-errors";
import { slackAppId, slackAppTokenVariable } from "./slack-ingress";

export type SlackDetails = { teamId: string; teamName?: string; appId?: string; channelName?: string };
export class InvalidCredentials extends Error {}
const appLookupFailed = JSON.stringify({ error: "app" });
const argument = "--channels-discover";

// Only this subprocess sees credentials. Keep the API endpoint fixed and never forward SDK errors or response bodies.
if (Bun.main === import.meta.path && process.argv[2] === argument) {
  try {
    const { WebClient } = await import("@slack/web-api");
    const { slackLogger } = await import("./slack-outbound");
    const token = process.env[slackTokenVariable];
    if (!token?.startsWith("xoxb-")) throw new InvalidCredentials();
    const client = new WebClient(token, {
      logger: slackLogger,
      timeout: 3500,
      retryConfig: { retries: 0 },
      rejectRateLimitedCalls: true,
    });
    const auth = await client.auth.test();
    if (!auth.team_id || !auth.bot_id || auth.is_enterprise_install) throw new Error();
    const channel = process.argv[3];
    const [bot, info] = await Promise.all([
      client.bots.info({ bot: auth.bot_id }).catch((error) => {
        if (process.env[slackAppTokenVariable] && platformError(error) !== "missing_scope") throw error;
        return undefined;
      }),
      channel ? client.conversations.info({ channel }).catch(() => undefined) : undefined,
    ]);
    if (process.env[slackAppTokenVariable] && !bot?.bot?.app_id) {
      process.stdout.write(appLookupFailed);
      process.exitCode = 2;
    } else {
      const details: SlackDetails = {
        teamId: auth.team_id,
        teamName: auth.team,
        appId: process.env[slackAppTokenVariable]?.startsWith("xapp-") ? bot?.bot?.app_id : undefined,
        channelName: info?.channel?.id === channel ? info?.channel?.name : undefined,
      };
      process.stdout.write(JSON.stringify(details));
    }
  } catch (error) {
    process.exitCode = error instanceof InvalidCredentials || credentialRejected(error) ? 3 : 1;
  }
}

export const discoverSlack = async (ctx: ExtensionContextBase, channelId: string, requireApp = false) => {
  const run = (envFromHost: string[]) =>
    ctx.process.run({
      command: [process.execPath, "--no-env-file", "--no-install", import.meta.path, argument, channelId],
      env: { BUN_BE_BUN: "1" },
      envFromHost,
      timeoutMs: 10000,
    });
  const result = await run([slackTokenVariable, slackAppTokenVariable])
    .catch((error) => {
      if (requireApp) throw error;
      return run([slackTokenVariable]);
    })
    .catch((error) => {
      const code = errorCode(error);
      if (
        code === "process_environment_not_granted" ||
        code === "process_environment_unavailable" ||
        code === "process_environment_not_requested"
      )
        throw new InvalidCredentials("Check the saved Slack tokens and reconnect.");
      return null;
    });
  if (result?.exitCode === 3) throw new InvalidCredentials("Check the Slack bot token and reconnect.");
  if (result?.exitCode === 2 && result.stdout.trim() === appLookupFailed)
    throw new InvalidCredentials(
      "Slack could not identify the app. Check the bot’s users:read permission and reconnect.",
    );
  try {
    if (!result) throw new Error();
    if (result.exitCode !== 0) throw new Error();
    const info: SlackDetails = JSON.parse(result.stdout);
    if (!slackTeamId.test(info.teamId) || (info.appId && !slackAppId.test(info.appId))) throw new Error();
    if (requireApp && !info.appId) throw new InvalidCredentials("Check the Slack app token and reconnect.");
    return info;
  } catch (error) {
    if (error instanceof InvalidCredentials) throw error;
    throw new Error("Could not verify Slack. Check the bot token and try again.");
  }
};
