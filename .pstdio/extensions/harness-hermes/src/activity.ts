import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { type ChannelMessage, publishChannelInbox } from "./channel-inbox";
import { hermesResource } from "./page/resource";
import { hermesProfile } from "./profile";

type Ctx = ExtensionContextBase;

const clip = (text: string, limit: number) => {
  const flat = text.trim().replace(/\s+/g, " ");
  return flat.length > limit ? `${flat.slice(0, limit - 1)}…` : flat;
};

const platformName = (platform: string) =>
  platform === "slack" ? "Slack" : platform.charAt(0).toUpperCase() + platform.slice(1);

/** Pushed events start with "Event: <summary>" (see events.ts); scheduled jobs carry their job prompt. */
const headline = (message: ChannelMessage) => {
  if (message.platform === "webhook") {
    const summary = /^Event: (.+)$/m.exec(message.message)?.[1];
    return summary ? `Event: ${clip(summary, 200)}` : "Handled a Prompt Studio event";
  }
  if (message.platform === "cron") return "Scheduled check";
  return `${message.userName} on ${platformName(message.platform)}: "${clip(message.message, 400)}"`;
};

/**
 * Every exchange Hermes had outside Prompt Studio's own sessions (Slack, scheduled checks, pushed
 * events) becomes an Activity entry with Hermes's answer in its thread.
 */
export async function publishHermesExchanges(ctx: Ctx) {
  const resource = hermesResource(ctx);
  const published = await publishChannelInbox(hermesProfile(ctx.projectId), async (message) => {
    if (!message.message.trim() && !message.response.trim()) return;
    const entry = await ctx.activity.publish(resource, {
      key: `hermes:${message.id}`,
      kind: "comment",
      body: headline(message),
    });
    if (!message.response.trim()) return;
    await ctx.activity.publish(resource, {
      key: `hermes-reply:${message.id}`,
      kind: "comment",
      body: clip(message.response, 1500),
      replyToId: entry.id,
    });
  });
  return { published };
}
