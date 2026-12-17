import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import type { DeliveryStatus } from "./delivery";
import { maxSlackMessageLength } from "./gateway-protocol";
import { slackLinks } from "./slack-links";

type ReplySegment = { id: string; text: string };

export const maxSlackReplySegments = 8;
export const maxSlackReplyLength = (maxSlackMessageLength - 100) * maxSlackReplySegments;
const highSurrogate = /[\uD800-\uDBFF]/;

export const replySegmentId = (conversationId: string, requestId: string, ordinal: number) =>
  Bun.CryptoHasher.hash("sha256", JSON.stringify([conversationId, requestId, ordinal]), "hex");

export const planReplySegments = (conversationId: string, requestId: string, answer: string): ReplySegment[] => {
  // Rewrite links before splitting so a segment boundary cannot leave half a link relative.
  const text = slackLinks(answer);
  if (text.length > maxSlackReplyLength) throw new Error("The Slack reply exceeds the supported segment limit.");
  const parts: ReplySegment[] = [];
  let start = 0;
  let ordinal = 0;
  while (start < text.length) {
    let end = Math.min(start + maxSlackMessageLength, text.length);
    if (end < text.length) {
      // Prefer a complete paragraph without splitting a Unicode code point.
      const paragraph = text.lastIndexOf("\n\n", end - 2);
      if (paragraph >= end - 100) end = paragraph + 2;
      if (highSurrogate.test(text[end - 1] ?? "") && text.length > end) end--;
    }
    const part = text.slice(start, end);
    if (part.trim()) {
      // Keep later delivery IDs stable when a blank segment is omitted.
      const id = replySegmentId(conversationId, requestId, ordinal);
      parts.push({ id, text: part });
    }
    ordinal++;
    start = end;
  }
  if (parts.length > maxSlackReplySegments) throw new Error("The Slack reply exceeds the supported segment limit.");
  return parts;
};

export const reconcileReplySegments = async (
  segments: ReplySegment[],
  receipts: {
    read(id: string): Promise<DeliveryStatus | undefined>;
    send(segment: ReplySegment): Promise<DeliveryStatus>;
  },
): Promise<DeliveryStatus> => {
  for (const segment of segments) {
    const status = await receipts.read(segment.id);
    if (status === "delivered") continue;
    if (status === "sending" || status === "uncertain") return "uncertain";
    if (status === "abandoned") return "abandoned";
    const next = await receipts.send(segment);
    if (next !== "delivered") return next;
  }
  return "delivered";
};

export type ConversationMessages = Awaited<ReturnType<CommandContext["sessions"]["getConversation"]>>["messages"];

/** Shortens text to one limit, marking the cut. */
export const shorten = (text: string, limit: number) =>
  text.length > limit ? `${text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, "")}…` : text;

/** The request's assistant message that holds its final text. */
export const finalMessage = (receipt: SessionSubmissionReceipt, messages: ConversationMessages) => {
  const ids = new Set(receipt.assistantMessageIds);
  const seen = new Set(messages.filter((message) => message.role === "assistant").map((message) => message.id));
  if (receipt.assistantMessageIds.some((id) => !seen.has(id))) return;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.role !== "assistant" || !ids.has(message.id)) continue;
    // Ignore trailing reasoning, but never fall back past a tool to earlier progress.
    if (message.parts.some((part) => part.type === "tool" || (part.type === "text" && part.text.trim())))
      return message;
  }
};

export const finalSlackText = (
  receipt: SessionSubmissionReceipt,
  messages: ConversationMessages,
  limit = maxSlackMessageLength,
) => {
  const last = finalMessage(receipt, messages);
  if (!last) return "";
  let afterTool = 0;
  for (let index = 0; index < last.parts.length; index++) {
    if (last.parts[index]?.type === "tool") afterTool = index + 1;
  }
  const text = last.parts
    .slice(afterTool)
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("")
    .trim();
  return shorten(text, limit);
};
