import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { slackChannelId, slackTeamId, slackTokenVariable } from "./gateway-protocol";
import { slackAppId, slackAppTokenVariable } from "./slack-ingress";

export const parseChannel = (text: string) => {
  const client = /^https:\/\/app\.slack\.com\/client\/(T[A-Z0-9]+)\/([CDG][A-Z0-9]+)(?:[/?#].*)?$/.exec(text);
  const archive = /^https:\/\/[a-z0-9-]+\.slack\.com\/archives\/([CDG][A-Z0-9]+)(?:[/?#].*)?$/.exec(text);
  const channelId = client?.[2] ?? archive?.[1] ?? text;
  if (channelId && !slackChannelId.test(channelId)) throw new Error("Paste a Slack channel link or channel ID.");
  return { channelId, teamId: client?.[1] };
};

export type SlackDetails = { teamId: string; teamName?: string; appId?: string; channelName?: string };
const argument = "--channels-discover";

// Only this subprocess sees credentials. Keep the API endpoint fixed and never forward SDK errors or response bodies.
if (Bun.main === import.meta.path && process.argv[2] === argument) {
  try {
    const { WebClient } = await import("@slack/web-api");
    const { slackLogger } = await import("./slack-outbound");
    const token = process.env[slackTokenVariable];
    if (!token?.startsWith("xoxb-")) throw new Error();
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
      client.bots.info({ bot: auth.bot_id }).catch(() => undefined),
      channel ? client.conversations.info({ channel }).catch(() => undefined) : undefined,
    ]);
    if (process.env[slackAppTokenVariable] && !bot?.bot?.app_id) {
      process.stdout.write(JSON.stringify({ error: "app" }));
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
  } catch {
    process.exitCode = 1;
  }
}

export const discoverSlack = async (ctx: ExtensionContextBase, channelId: string) => {
  const run = (envFromHost: string[]) =>
    ctx.process.run({
      command: [process.execPath, "--no-env-file", "--no-install", import.meta.path, argument, channelId],
      env: { BUN_BE_BUN: "1" },
      envFromHost,
      timeoutMs: 10000,
    });
  const result = await run([slackTokenVariable, slackAppTokenVariable])
    .catch(() => run([slackTokenVariable]))
    .catch(() => null);
  if (result?.exitCode === 2)
    throw new Error("Slack could not identify the app. Check the bot’s users:read permission and reconnect.");
  try {
    if (!result) throw new Error();
    if (result.exitCode !== 0) throw new Error();
    const info: SlackDetails = JSON.parse(result.stdout);
    if (!slackTeamId.test(info.teamId) || (info.appId && !slackAppId.test(info.appId))) throw new Error();
    return info;
  } catch {
    throw new Error("Could not verify Slack. Check the bot token and try again.");
  }
};
