import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { setInboundStatus } from "./inbound-status";
import { type Inbound, type InboundFile, readInbound } from "./inbound-store";
import { finalSlackText } from "./reply-segments";
import { slackFilesPrompt } from "./slack-files";

const quietReply = "NO_SLACK_REPLY";
/** The longest prompt Supervisor's external-start and external-continue accept. */
export const maxRequestPromptLength = 20_000;
// The file note is appended after the mention check so a file name cannot address the agent.
export const threadPrompt = (event: Inbound, text: string, fileNote = "") => {
  if (event.messageTs === event.threadTs || event.channelId.startsWith("D")) return `${text}${fileNote}`;
  const directed = event.kind === "app_mention" || (event.botUserId && text.includes(`<@${event.botUserId}>`));
  const instruction = directed
    ? "You were directly mentioned. Reply to this message.\n"
    : `This is a follow-up in a Slack thread where you were mentioned. Keep the context. Reply only to a question or request for you, or when you can usefully contribute. For acknowledgements, messages to others or unrelated discussion, take no action and output exactly ${quietReply} with no other text.\n`;
  return `${instruction}External Slack message from ${event.senderId}:\n\n${text}${fileNote}`;
};

/** Builds the request from the staged message text and the outcome of each shared file. */
export const slackRequest = async (ctx: CommandContext, event: Inbound, files: InboundFile[]) => {
  const stored = await readInbound(ctx.storage, event.id);
  if (!stored.record.asset) throw new Error("The Slack message payload is unavailable.");
  const payload = await new Response(await ctx.storage.assets.read(stored.record.asset)).arrayBuffer();
  const decoded = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(payload);
  const message = decoded.trim() ? decoded : "(No message text.)";
  const budget = maxRequestPromptLength - threadPrompt(event, message).length;
  return {
    text: threadPrompt(event, message, slackFilesPrompt(files, event, budget)),
    attachments: files.flatMap(({ fileId }) => (fileId ? [{ file_id: fileId }] : [])),
  };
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
