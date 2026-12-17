import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import type { DeliveryStatus } from "./delivery";
import { maxSlackMessageLength } from "./gateway-protocol";
import { fenceAt, pageLinkSpans } from "./slack-links";

type ReplySegment = { id: string; text: string };

export const maxSlackReplySegments = 8;
export const maxSlackReplyLength = (maxSlackMessageLength - 100) * maxSlackReplySegments;
const highSurrogate = /[\uD800-\uDBFF]/;

export const replySegmentId = (conversationId: string, requestId: string, ordinal: number) =>
  Bun.CryptoHasher.hash("sha256", JSON.stringify([conversationId, requestId, ordinal]), "hex");

// Where a segment from `start` ends: a paragraph or code line if one ends nearby, room to close a
// cut code block, never inside a Prompt Studio link and never inside a code point.
const segmentEnd = (text: string, start: number, budget: number, links: [number, number][], continuous: boolean) => {
  let end = Math.min(start + budget, text.length);
  if (end === text.length) return end;
  const paragraph = text.lastIndexOf("\n\n", end - 2);
  if (paragraph >= end - 100) end = paragraph + 2;
  const cut = continuous ? undefined : fenceAt(text, end);
  if (cut) {
    end = Math.min(end, start + budget - cut.marker.length - 1);
    const line = text.lastIndexOf("\n", end - 1);
    if (line >= Math.max(start, end - 300)) end = line + 1;
  }
  // A link that would straddle the boundary moves whole to the next segment.
  const link = links.find(([from, to]) => from > start && from < end && end < to);
  if (link) end = link[0];
  if (highSurrogate.test(text[end - 1] ?? "")) end--;
  return end;
};

/**
 * Split a reply into Slack-sized segments without cutting a code point or a Prompt Studio link.
 * Multipart segments post as separate messages and are each rewritten when sent, so a split inside
 * a code block closes it and reopens it in the next segment. A stream's segments build one message:
 * pass `continuous` with text whose links are already rewritten.
 */
export const planReplySegments = (
  conversationId: string,
  requestId: string,
  text: string,
  { continuous = false } = {},
): ReplySegment[] => {
  if (text.length > maxSlackReplyLength) throw new Error("The Slack reply exceeds the supported segment limit.");
  const links = pageLinkSpans(text);
  const parts: ReplySegment[] = [];
  let start = 0;
  let ordinal = 0;
  let reopen = "";
  while (start < text.length) {
    const end = segmentEnd(text, start, maxSlackMessageLength - reopen.length, links, continuous);
    const cut = continuous || end >= text.length ? undefined : fenceAt(text, end);
    const part = `${reopen}${text.slice(start, end)}${cut ? `${text[end - 1] === "\n" ? "" : "\n"}${cut.marker}` : ""}`;
    if (text.slice(start, end).trim()) {
      // Keep later delivery IDs stable when a blank segment is omitted.
      const id = replySegmentId(conversationId, requestId, ordinal);
      parts.push({ id, text: part });
    }
    reopen = cut ? `${cut.opening.trimStart()}\n` : "";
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
