import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import type { DeliveryStatus } from "./delivery";
import { maxSlackMessageLength } from "./gateway-protocol";
import { fencedBlocks, pageLinkSpans } from "./slack-links";

type ReplySegment = { id: string; text: string };

export const maxSlackReplySegments = 8;
export const maxSlackReplyLength = (maxSlackMessageLength - 100) * maxSlackReplySegments;
const highSurrogate = /[\uD800-\uDBFF]/;

export const replySegmentId = (conversationId: string, requestId: string, ordinal: number) =>
  Bun.CryptoHasher.hash("sha256", JSON.stringify([conversationId, requestId, ordinal]), "hex");

// Fences with longer markers are not closed and reopened between messages, which bounds the overhead.
const maxRepairedMarker = 16;

/**
 * How a reply is split. "pretty" prefers paragraph and code-line breaks; "tight" keeps only links and
 * fence lines whole; "plain" cuts at the size limit and always fits the segment limit.
 */
type SplitMode = "pretty" | "tight" | "plain";

type Fence = ReturnType<typeof fencedBlocks>[number];
interface SplitRules {
  /** Spans a split must not cut: Prompt Studio links and fence lines. */
  whole: [number, number][];
  /** The code block a split at this index would cut, which is closed and reopened between messages. */
  codeAt(index: number): Fence | undefined;
}

const splitRules = (text: string, mode: SplitMode): SplitRules => {
  if (mode === "plain") return { whole: [], codeAt: () => undefined };
  const fences = fencedBlocks(text);
  const lines = fences.flatMap(({ start, body, close, end }): [number, number][] => [
    [start, body],
    [close, end],
  ]);
  return {
    whole: [...pageLinkSpans(text), ...lines],
    codeAt: (index) =>
      fences.find(({ body, close, marker }) => index >= body && index < close && marker.length <= maxRepairedMarker),
  };
};

// The preferred end of a message from `start`, at most `limit`.
const preferredEnd = (text: string, start: number, limit: number, mode: SplitMode, rules: SplitRules) => {
  let end = limit;
  if (end >= text.length || mode === "plain") return end;
  if (mode === "pretty") {
    const paragraph = text.lastIndexOf("\n\n", end - 2);
    if (paragraph >= end - 100 && paragraph + 2 > start) end = paragraph + 2;
  }
  const cut = rules.codeAt(end);
  if (cut) {
    end = Math.min(end, limit - cut.marker.length - 1);
    const line = text.lastIndexOf("\n", end - 1);
    if (mode === "pretty" && line >= end - 300 && line + 1 > start) end = line + 1;
  }
  const span = rules.whole.find(([from, to]) => from < end && end < to);
  return span && span[0] > start ? span[0] : end;
};

// The message from `start`, shrunk until it fits with its fences. It always advances.
const fitMessage = (text: string, start: number, end: number, reopen: string, rules: SplitRules) => {
  for (;;) {
    if (end < text.length && end - 1 > start && highSurrogate.test(text[end - 1] ?? "")) end--;
    const cut = end < text.length ? rules.codeAt(end) : undefined;
    const close = cut ? `${text[end - 1] === "\n" ? "" : "\n"}${cut.marker}` : "";
    const part = `${reopen}${text.slice(start, end)}${close}`;
    if (part.length <= maxSlackMessageLength) return { end, text: part, reopen: cut ? `${cut.marker}\n` : "" };
    end = Math.max(start + 1, end - (part.length - maxSlackMessageLength));
  }
};

const splitReply = (text: string, mode: SplitMode) => {
  const rules = splitRules(text, mode);
  const parts: { start: number; end: number; text: string }[] = [];
  let start = 0;
  let reopen = "";
  while (start < text.length) {
    const limit = Math.min(start + maxSlackMessageLength - reopen.length, text.length);
    const message = fitMessage(text, start, preferredEnd(text, start, limit, mode, rules), reopen, rules);
    parts.push({ start, end: message.end, text: message.text });
    reopen = message.reopen;
    start = message.end;
  }
  return parts;
};

/**
 * Split a reply into Slack-sized segments. Multipart segments post as separate messages and are each
 * rewritten when sent, so splits keep Prompt Studio links and fence lines whole and close and reopen a
 * cut code block. When that formatting would need more than the segment limit, splitting falls back
 * to tighter modes. A stream's segments build one message: pass `continuous` with text whose links
 * are already rewritten, and it is cut only at the size limit.
 */
export const planReplySegments = (
  conversationId: string,
  requestId: string,
  text: string,
  { continuous = false } = {},
): ReplySegment[] => {
  if (text.length > maxSlackReplyLength) throw new Error("The Slack reply exceeds the supported segment limit.");
  const modes: SplitMode[] = continuous ? ["plain"] : ["pretty", "tight", "plain"];
  for (const mode of modes) {
    const split = splitReply(text, mode);
    // Keep later delivery IDs stable when a blank segment is omitted.
    const parts = split.flatMap(({ start, end, text: part }, ordinal) =>
      text.slice(start, end).trim() ? [{ id: replySegmentId(conversationId, requestId, ordinal), text: part }] : [],
    );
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
