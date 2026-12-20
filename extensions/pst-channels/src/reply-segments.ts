import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import type { DeliveryStatus } from "./delivery";
import { maxSlackMessageLength } from "./gateway-protocol";
import { fencedBlocks, slackLinkSpans, slackLinks } from "./slack-links";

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
type Fence = ReturnType<typeof fencedBlocks>[number];
// Longer fence markers are not closed and reopened between messages, which bounds the overhead.
const maxBalancedMarker = 100;

// The preferred end of a segment from `start`, at most `limit`.
const segmentEnd = (text: string, start: number, limit: number, mode: SplitMode, links: [number, number][]) => {
  let end = limit;
  if (end === text.length || mode === "plain") return end;
  if (mode === "pretty") {
    const paragraph = text.lastIndexOf("\n\n", end - 2);
    if (paragraph >= end - 100 && paragraph + 2 > start) end = paragraph + 2;
  }
  // A link that would straddle the boundary moves whole to the next segment.
  const link = links.find(([from, to]) => from < end && end < to);
  return link && link[0] > start ? link[0] : end;
};

// Where a fence line's marker ends, after any indent.
const markerEnd = (text: string, line: number) =>
  line + (/^ {0,3}(`+|~+)/.exec(text.slice(line, line + 110))?.[0].length ?? 0);

// Keep fence lines whole and the end after `start`. A split inside an opening line moves before it,
// one inside a closing line moves to its start, which leaves that block cut. A fence line that starts
// the post and cannot fit is cut after its marker or later: a closing line then closes its block.
const keepFenceLines = (text: string, end: number, start: number, fences: Fence[]) => {
  const opening = fences.find((fence) => end > fence.start && end < fence.body);
  if (opening) return opening.start > start ? opening.start : Math.max(end, markerEnd(text, opening.start));
  const closing = fences.find((fence) => end > fence.close && end < fence.end);
  if (!closing) return end;
  return closing.close > start ? closing.close : Math.max(end, markerEnd(text, closing.close));
};

// The block a post ending at `end` leaves open, which the post closes and the next reopens.
const cutBlock = (text: string, end: number, fences: Fence[]) =>
  end < text.length
    ? fences.find(
        (fence) => end > fence.start && end < (fence.close < fence.end ? markerEnd(text, fence.close) : fence.end),
      )
    : undefined;

// The post from `start` to at most `end`, shrunk until it fits with the fence it closes. Every
// shrink keeps fence lines whole, and the post always advances. A block it cuts is closed at its end,
// including one whose opening line is longer than a post.
const fitPost = (text: string, start: number, end: number, reopen: string, fences: Fence[]) => {
  for (;;) {
    end = Math.max(start + 1, keepFenceLines(text, end, start, fences));
    if (end < text.length && end - 1 > start && highSurrogate.test(text[end - 1] ?? "")) end--;
    const cut = cutBlock(text, end, fences);
    const close = cut ? `${text[end - 1] === "\n" ? "" : "\n"}${cut.marker}` : "";
    const part = `${reopen}${text.slice(start, end)}${close}`;
    if (part.length <= maxSlackMessageLength) return { start, end, text: part, cut };
    end = Math.max(start + 1, end - (part.length - maxSlackMessageLength));
  }
};

/**
 * Each Slack post is read on its own, so a code block cut between posts is closed at the end of one
 * and reopened at the start of the next. Otherwise the next post would read its closing fence as an
 * opening one and show the text after it, links included, as code.
 */
const splitReply = (text: string, mode: SplitMode, balanced: boolean) => {
  const links = mode === "plain" ? [] : slackLinkSpans(text);
  const fences =
    balanced && mode !== "plain" ? fencedBlocks(text).filter(({ marker }) => marker.length <= maxBalancedMarker) : [];
  const parts: { start: number; end: number; text: string }[] = [];
  let start = 0;
  let reopen = "";
  while (start < text.length) {
    const limit = Math.min(start + maxSlackMessageLength - reopen.length, text.length);
    const { cut, ...part } = fitPost(text, start, segmentEnd(text, start, limit, mode, links), reopen, fences);
    parts.push(part);
    // A post that ends at a block's closing line already closes it: the next one starts after the
    // closing marker instead of reopening an empty block.
    const closed = cut && part.end === cut.close;
    reopen = cut && !closed ? `${cut.marker}\n` : "";
    start = closed ? markerEnd(text, cut.close) : part.end;
  }
  return parts;
};

/**
 * Split a reply into Slack-sized segments, with its Prompt Studio links rewritten once for the whole
 * reply. Splits keep rewritten links and fence lines whole, and each multipart post closes and reopens
 * a code block it cuts. When that needs more than the segment limit, splitting cuts at the size limit.
 * A stream's segments build one message: pass `continuous` so code blocks are not closed between them.
 * Segment text is final: it is posted or streamed as is.
 */
export const planReplySegments = (
  conversationId: string,
  requestId: string,
  reply: string,
  { continuous = false, previousLinks = false } = {},
): ReplySegment[] => {
  const text = slackLinks(reply, previousLinks);
  if (text.length > maxSlackReplyLength) throw new Error("The Slack reply exceeds the supported segment limit.");
  for (const mode of ["pretty", "tight", "plain"] as const) {
    // Keep later delivery IDs stable when a blank segment is omitted.
    const parts = splitReply(text, mode, !continuous).flatMap(({ start, end, text: part }, ordinal) =>
      text.slice(start, end).trim() ? [{ id: replySegmentId(conversationId, requestId, ordinal), text: part }] : [],
    );
    if (parts.length <= maxSlackReplySegments) return parts;
  }
  throw new Error("The Slack reply exceeds the supported segment limit.");
};

/** The split Channels used before it rewrote Prompt Studio links. Replies it started finish with it. */
export const planEarlierReplySegments = (conversationId: string, requestId: string, text: string): ReplySegment[] => {
  if (text.length > maxSlackReplyLength) throw new Error("The Slack reply exceeds the supported segment limit.");
  const parts: ReplySegment[] = [];
  let start = 0;
  let ordinal = 0;
  while (start < text.length) {
    let end = Math.min(start + maxSlackMessageLength, text.length);
    if (end < text.length) {
      const paragraph = text.lastIndexOf("\n\n", end - 2);
      if (paragraph >= end - 100) end = paragraph + 2;
      if (highSurrogate.test(text[end - 1] ?? "") && text.length > end) end--;
    }
    const part = text.slice(start, end);
    if (part.trim()) parts.push({ id: replySegmentId(conversationId, requestId, ordinal), text: part });
    ordinal++;
    start = end;
  }
  if (parts.length > maxSlackReplySegments) throw new Error("The Slack reply exceeds the supported segment limit.");
  return parts;
};

const payloadDigest = (text: string) => Bun.CryptoHasher.hash("sha256", text, "hex");

/**
 * The segments of a multipart reply, resuming the split that staged its existing segments. Segment IDs
 * follow their position, so a reply started before an upgrade must keep the earlier split; otherwise a
 * delivered segment could stand for different text and the rest would be lost. The earlier split holds
 * the reply's text as written, so its segments are staged with `linksRewritten` false and their links are
 * rewritten when sent. Undefined when staged segments match no known split.
 */
export const resumeReplySegments = async (
  conversationId: string,
  requestId: string,
  reply: string,
  stagedDigest: (id: string) => Promise<string | undefined>,
) => {
  const plans = [
    { split: () => planReplySegments(conversationId, requestId, reply), linksRewritten: true },
    { split: () => planReplySegments(conversationId, requestId, reply, { previousLinks: true }), linksRewritten: true },
    { split: () => planEarlierReplySegments(conversationId, requestId, reply), linksRewritten: false },
  ];
  for (const { split, linksRewritten } of plans) {
    const parts = split();
    const digests = await Promise.all(parts.map((part) => stagedDigest(part.id)));
    if (parts.every((part, index) => digests[index] === undefined || digests[index] === payloadDigest(part.text)))
      return { parts, linksRewritten };
  }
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
    for (let next = index + 1; next < messages.length; next++) {
      const role = messages[next]?.role;
      if (role === "assistant" || role === "user") break;
      if (role === "tool") return;
    }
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
  let text = "";
  let previous = "";
  for (const part of last.parts.slice(afterTool)) {
    if (part.type === "reasoning" || part.type === "step-finish") {
      if (text.trim()) previous = text;
      text = "";
    }
    if (part.type === "text") text += part.text;
  }
  return shorten(text.trim() || previous.trim(), limit);
};
