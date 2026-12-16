import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { maxSlackMessageLength } from "./gateway-protocol";
import { setInboundStatus } from "./inbound-status";
import { type Inbound, type InboundFile, readInbound } from "./inbound-store";
import { finalSlackText } from "./reply-segments";
import { slackFilesPrompt } from "./slack-files";

export const quietReply = "NO_SLACK_REPLY";
/** The longest prompt Supervisor's external-start and external-continue accept. */
export const maxRequestPromptLength = 20_000;

const startsConversation = (event: Inbound) => event.messageTs === event.threadTs || event.channelId.startsWith("D");
const mentionsBot = (event: Inbound, text: string) =>
  event.kind === "app_mention" || (!!event.botUserId && text.includes(`<@${event.botUserId}>`));

export const readInboundText = async (ctx: CommandContext, event: Inbound) => {
  const stored = await readInbound(ctx.storage, event.id);
  if (!stored.record.asset) throw new Error("The Slack message payload is unavailable.");
  const payload = await new Response(await ctx.storage.assets.read(stored.record.asset)).arrayBuffer();
  return new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(payload);
};

/** Whether the message starts a conversation or addresses the bot, so it always deserves a reply. */
export const isDirected = async (ctx: CommandContext, event: Inbound) =>
  startsConversation(event) || event.kind === "app_mention" || mentionsBot(event, await readInboundText(ctx, event));

// The file note is appended after the mention check so a file name cannot address the agent.
export const threadPrompt = (event: Inbound, text: string, fileNote = "") => {
  if (startsConversation(event)) return `${text}${fileNote}`;
  const instruction = mentionsBot(event, text)
    ? "You were directly mentioned. Reply to this message.\n"
    : `This is a follow-up in a Slack thread where you were mentioned. Keep the context. Reply only to a question or request for you, or when you can usefully contribute. For acknowledgements, messages to others or unrelated discussion, take no action and output exactly ${quietReply} with no other text.\n`;
  return `${instruction}External Slack message from ${event.senderId}:\n\n${text}${fileNote}`;
};

/** Builds the request from the staged message text and the outcome of each shared file. */
export const slackRequest = async (ctx: CommandContext, event: Inbound, files: InboundFile[], opening = "") => {
  const decoded = await readInboundText(ctx, event);
  const message = decoded.trim() ? decoded : "(No message text.)";
  const budget = maxRequestPromptLength - opening.length - threadPrompt(event, message).length;
  return {
    text: `${opening}${threadPrompt(event, message, slackFilesPrompt(files, event, budget))}`,
    attachments: files.flatMap(({ fileId }) => (fileId ? [{ file_id: fileId }] : [])),
  };
};

// Leaves out the plan Slack already shows. A shortened plan leaves the rest of its text to the answer.
export const withoutPlan = (full: string, posted?: string) => {
  if (!posted) return full;
  if (full.startsWith(posted)) return full.slice(posted.length).trim();
  const shown = posted.slice(0, -1);
  return posted.endsWith("…") && full.startsWith(shown) ? `…${full.slice(shown.length)}` : full;
};

export const readFinal = async (
  ctx: CommandContext,
  event: Inbound,
  receipt: SessionSubmissionReceipt,
  limit?: number,
  settle: (status: "failed" | "completed", diagnostic?: string) => Promise<unknown> = (status, diagnostic) =>
    setInboundStatus(ctx, event, status, diagnostic),
  // Text already posted as the request's early plan. The answer never repeats it.
  posted?: string,
) => {
  const { messages } = await ctx.sessions.getConversation(receipt.sessionId);
  // Read the whole text when a plan comes first, so the plan never takes space from the answer's limit.
  const max = limit ?? maxSlackMessageLength;
  const full = finalSlackText(receipt, messages, posted ? Number.POSITIVE_INFINITY : max);
  let text = withoutPlan(full, posted);
  if (text.length > max) text = `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
  // An answer that is only the plan text is already in the thread. Short direct answers look like this.
  if (full && !text) await settle("completed");
  else if (!text) await settle("failed", "missing_reply");
  else if (text === quietReply && event.messageTs !== event.threadTs && !event.channelId.startsWith("D"))
    await settle("completed");
  else return text;
};
