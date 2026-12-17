import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import type { DeliveryStatus } from "./delivery";
import { maxSlackMessageLength } from "./gateway-protocol";
import { slackLinkSpans, slackLinks } from "./slack-links";

type ReplySegment = { id: string; text: string };

export const maxSlackReplySegments = 8;
export const maxSlackReplyLength = (maxSlackMessageLength - 100) * maxSlackReplySegments;
const highSurrogate = /[\uD800-\uDBFF]/;

export const replySegmentId = (conversationId: string, requestId: string, ordinal: number) =>
  Bun.CryptoHasher.hash("sha256", JSON.stringify([conversationId, requestId, ordinal]), "hex");

/**
 * How a reply is split. "pretty" prefers paragraph breaks; "tight" only keeps links whole; "plain"
 * cuts at the size limit and always fits the segment limit.
 */
type SplitMode = "pretty" | "tight" | "plain";

// Where a segment from `start` ends.
const segmentEnd = (text: string, start: number, mode: SplitMode, links: [number, number][]) => {
  let end = Math.min(start + maxSlackMessageLength, text.length);
  if (end === text.length) return end;
  if (mode === "pretty") {
    const paragraph = text.lastIndexOf("\n\n", end - 2);
    if (paragraph >= end - 100 && paragraph + 2 > start) end = paragraph + 2;
  }
  // A link that would straddle the boundary moves whole to the next segment.
  const link = links.find(([from, to]) => from < end && end < to);
  if (link && link[0] > start) end = link[0];
  // Never split a code point.
  return end - 1 > start && highSurrogate.test(text[end - 1] ?? "") ? end - 1 : end;
};

const splitReply = (text: string, mode: SplitMode) => {
  const links = mode === "plain" ? [] : slackLinkSpans(text);
  const parts: { start: number; end: number }[] = [];
  for (let start = 0; start < text.length; start = parts.at(-1)!.end) {
    parts.push({ start, end: segmentEnd(text, start, mode, links) });
  }
  return parts;
};

/**
 * Split a reply into Slack-sized segments, with its Prompt Studio links rewritten once for the whole
 * reply, so a code block or link cut between segments cannot change how a link reads. Splits keep
 * rewritten links whole; when that needs more than the segment limit, splitting cuts at the size limit.
 * Segment text is final: it is posted or streamed as is.
 */
export const planReplySegments = (conversationId: string, requestId: string, reply: string): ReplySegment[] => {
  const text = slackLinks(reply);
  if (text.length > maxSlackReplyLength) throw new Error("The Slack reply exceeds the supported segment limit.");
  for (const mode of ["pretty", "tight", "plain"] as const) {
    // Keep later delivery IDs stable when a blank segment is omitted.
    const parts = splitReply(text, mode).flatMap(({ start, end }, ordinal) => {
      const part = text.slice(start, end);
      return part.trim() ? [{ id: replySegmentId(conversationId, requestId, ordinal), text: part }] : [];
    });
    if (parts.length <= maxSlackReplySegments) return parts;
  }
  throw new Error("The Slack reply exceeds the supported segment limit.");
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
