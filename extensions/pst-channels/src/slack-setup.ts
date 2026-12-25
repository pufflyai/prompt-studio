import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { slackChannelId, slackTeamId } from "./gateway-protocol";
import { slackAppId } from "./slack-ingress";

export const parseChannel = (text: string) => {
  const client = /^https:\/\/app\.slack\.com\/client\/(T[A-Z0-9]+)\/([CDG][A-Z0-9]+)(?:[/?#].*)?$/.exec(text);
  const archive = /^https:\/\/[a-z0-9-]+\.slack\.com\/archives\/([CDG][A-Z0-9]+)(?:[/?#].*)?$/.exec(text);
  const channelId = client?.[2] ?? archive?.[1] ?? text;
  if (channelId && !slackChannelId.test(channelId)) throw new Error("Paste a Slack channel link or channel ID.");
  return { channelId, teamId: client?.[1] };
};

export type SlackDetails = { teamId: string; teamName?: string; appId?: string; channelName?: string };

import { commandRef } from "@pstdio/sdk/extensions";

const inspect = commandRef<{ channelId: string }, SlackDetails>({ extensionId: "pstdio.channel-slack", id: "inspect" });
export const discoverSlack = async (ctx: ExtensionContextBase, channelId: string) => {
  const result = await ctx.commands.execute(inspect, { params: { channelId } });
  if (!result.ok) throw new Error(result.reason || "Install and enable Slack for Channels.");
  const info = result.value;
  if (
    !info ||
    typeof info.teamId !== "string" ||
    !slackTeamId.test(info.teamId) ||
    (info.appId !== undefined && (typeof info.appId !== "string" || !slackAppId.test(info.appId))) ||
    (info.channelName !== undefined && typeof info.channelName !== "string") ||
    (info.teamName !== undefined && typeof info.teamName !== "string")
  )
    throw new Error("Could not verify Slack.");
  return info;
};

// The device credential store may have been locked during startup or wake.
export const credentialsRestored = async (
  ctx: ExtensionContextBase,
  saved: { teamId: string; inboundAppId?: string },
) => {
  if (saved.teamId.startsWith("@")) return false;
  const details = await discoverSlack(ctx, "").catch(() => null);
  return details?.teamId === saved.teamId && (!saved.inboundAppId || details.appId === saved.inboundAppId);
};
