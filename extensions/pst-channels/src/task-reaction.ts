import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { channelError, requireTaskAuthority } from "./authorization";
import type { Operation } from "./contracts";
import { type PostResult, slackMessageId } from "./delivery";
import { slackTeamId } from "./gateway-protocol";
import { allowsInbound, type Inbound, inboundId, readBinding, readInbound } from "./inbound-store";
import { ownerOf } from "./request-owner";
import { currentDelivery, readConnection, readDelivery } from "./store";

type Reaction = Extract<Operation, { operation: "reaction" }>;
type Route = {
  runId: string;
  send(event: Inbound, reaction: Reaction, permit: () => Promise<boolean>): Promise<PostResult>;
};
// Only the live router can call the provider with its verified automation identity.
export const reactionRoutes = new Map<string, Route>();

const refused = () => channelError("access_denied", "React only to messages in the current Slack conversation.");

async function inConversation(ctx: CommandContext, event: Inbound, messageTs: string) {
  if (messageTs === event.messageTs || messageTs === event.threadTs) return true;
  const { value } = await readInbound(ctx.storage, inboundId({ ...event, messageTs }));
  if (value) return value.conversationId === event.conversationId && value.botUserId === event.botUserId;
  const { records } = await ctx.storage.records.query({
    index: "deliveries",
    where: {
      all: [
        {
          any: [
            { field: "receipt", op: "eq", value: messageTs },
            { field: "uploadTs", op: "eq", value: messageTs },
          ],
        },
        { field: "targetTeam", op: "eq", value: event.teamId },
        { field: "targetChannel", op: "eq", value: event.channelId },
        { field: "status", op: "eq", value: "delivered" },
      ],
    },
    fields: ["id"],
    limit: 1,
  });
  const id = records[0]?.fields.id;
  if (typeof id !== "string") return false;
  const delivery = (await readDelivery(ctx.storage, id)).value;
  if (!delivery || delivery.target.threadTs !== event.threadTs || delivery.target.botUserId !== event.botUserId)
    return false;
  // Stream operations and explicit posts use connection generations, not the source generation.
  if (delivery.post?.inboundId) {
    const origin = (await readInbound(ctx.storage, delivery.post.inboundId)).value;
    return origin?.conversationId === event.conversationId;
  }
  return delivery.grantId === `slack-binding:${event.channelId}:${event.generation}`;
}

export const react = defineCommand({
  id: "react",
  cli: true,
  title: l10n("react.title", "React to a message in the current Slack thread"),
  params: {
    emoji: params.text({ required: true, label: l10n("react.emoji", "Slack emoji name") }),
    messageTs: params.text({ label: l10n("react.timestamp", "Slack message timestamp") }),
    remove: params.boolean({ label: l10n("react.remove", "Remove the bot's reaction") }),
  },
  async run(ctx, { emoji, messageTs, remove }) {
    const { subject, deviceId } = requireTaskAuthority(ctx);
    if (subject.kind !== "session-request") throw refused();
    if (!/^[a-z0-9_+-]{1,100}(?:::skin-tone-[2-6])?$/.test(emoji))
      throw new Error("Enter a Slack emoji name without surrounding colons.");
    if (messageTs !== undefined && !slackMessageId.test(messageTs)) throw refused();
    const { value: event } = await ownerOf(ctx.storage, subject.requestId, { sessionId: subject.sessionId });
    if (!event?.botUserId || !slackTeamId.test(event.teamId) || event.status !== "submitted") throw refused();
    const timestamp = messageTs ?? event.messageTs;
    if (!(await inConversation(ctx, event, timestamp))) throw refused();
    const route = reactionRoutes.get(ctx.projectId);
    if (!route) throw new Error("Slack reactions are unavailable. Check the connected Slack provider.");
    const permit = async () => {
      const { value: c } = await readConnection(ctx.storage, event.teamId);
      const { value: b } = await readBinding(ctx.storage, event.channelId);
      const { value: current } = await readInbound(ctx.storage, event.id);
      return (
        !ctx.signal.aborted &&
        reactionRoutes.get(ctx.projectId) === route &&
        !!c?.desired &&
        c.health === "verified" &&
        c.runId === route.runId &&
        c.deviceId === deviceId &&
        c.teamId === event.teamId &&
        c.inboundAppId === event.appId &&
        currentDelivery(c, event.connectionGeneration) &&
        b?.generation === event.generation &&
        b.workspaceId === c.workspaceId &&
        allowsInbound(b, event) &&
        current?.status === "submitted" &&
        !current.joinedId &&
        current.requestId === subject.requestId &&
        current.sessionId === subject.sessionId
      );
    };
    if (!(await permit())) throw refused();
    const action = remove ? "remove" : "add";
    const result = await route.send(event, { operation: "reaction", action, emoji, messageTs: timestamp }, permit);
    if (result.kind === "accessDenied") throw refused();
    if (result.kind === "rateLimited")
      throw new Error(`Slack rate limited this reaction. Try again in ${result.retryAfterMs} ms.`);
    if (result.kind === "rejected")
      throw new Error("Slack rejected the reaction. Check the emoji, message and reactions:write scope.");
    if (result.kind !== "delivered") throw new Error("Slack did not confirm the reaction.");
    return { action, emoji, messageTs: timestamp };
  },
});
