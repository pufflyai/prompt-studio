import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { setInboundStatus } from "./inbound-status";
import type { Inbound } from "./inbound-store";
import { finalSlackText } from "./reply-segments";

const quietReply = "NO_SLACK_REPLY";
export const threadPrompt = (event: Inbound, text: string) => {
  if (event.messageTs === event.threadTs || event.channelId.startsWith("D")) return text;
  const directed = event.kind === "app_mention" || (event.botUserId && text.includes(`<@${event.botUserId}>`));
  const instruction = directed
    ? "You were directly mentioned. Reply to this message.\n"
    : `This is a follow-up in a Slack thread where you were mentioned. Keep the context. Reply only to a question or request for you, or when you can usefully contribute. For acknowledgements, messages to others or unrelated discussion, take no action and output exactly ${quietReply} with no other text.\n`;
  return `${instruction}External Slack message from ${event.senderId}:\n\n${text}`;
};

export const readFinal = async (
  ctx: CommandContext,
  event: Inbound,
  receipt: SessionSubmissionReceipt,
  limit?: number,
) => {
  const text = finalSlackText(receipt, (await ctx.sessions.getConversation(receipt.sessionId)).messages, limit);
  if (!text) await setInboundStatus(ctx, event, "failed", "missing_reply");
  else if (text === quietReply && event.messageTs !== event.threadTs && !event.channelId.startsWith("D"))
    await setInboundStatus(ctx, event, "completed");
  else return text;
};
