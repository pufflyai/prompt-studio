import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { channelSlot } from "./channel-records";
import { maxSlackMessageLength } from "./gateway-protocol";
import type { Inbound } from "./inbound-store";
import { save, schemaValue } from "./store";
import { quietReply } from "./thread-reply";

export type ConversationMessages = Awaited<ReturnType<CommandContext["sessions"]["getConversation"]>>["messages"];

/**
 * Returns the agent's opening text for the request once it is complete: the text before its first
 * tool call, or a whole message that a later message followed. Returns undefined while it may still
 * appear or grow, and null when the request has no opening to post. A quiet reply is never an
 * opening. `isComplete` settles an opening that has nothing after it, for example while the request
 * waits for input.
 */
export const earlyPlanText = (
  requestId: string,
  messages: ConversationMessages,
  isComplete: (opening: string) => boolean = () => false,
  awaitingInput = false,
  ids: string[] = [],
): string | null | undefined => {
  const turn = requestMessages(requestId, messages, ids);
  if (!turn) return;
  for (const [index, message] of turn.entries()) {
    if (!message || message.role === "user") return null;
    if (message.role === "tool") return null;
    if (message.role !== "assistant") continue;
    const { opening, usedTool, settled, streaming } = openingOf(message);
    if (!opening) {
      if (usedTool) return null;
      continue;
    }
    if (opening === quietReply) return null;
    // Text still streaming never settles by waiting. Harnesses that stream plain text deltas give no
    // marker, so waiting settles only an opening that ends a sentence.
    const waited = isComplete(opening);
    const complete = settled || awaitingInput || (!streaming && endsSentence(opening) && waited);
    return classifyOpening({ opening, usedTool, settled: complete, streaming }, turn.slice(index + 1));
  }
};

/** Whether the agent reasoned or used a tool after the request's opening, so the opening was not its answer. */
export const workedAfterOpening = (opener: ConversationMessages[number], messages: ConversationMessages) => {
  const later = messages.slice(messages.indexOf(opener) + 1);
  const nextUser = later.findIndex((next) => next.role === "user");
  const turn = (nextUser < 0 ? later : later.slice(0, nextUser)).filter(
    (next) => next.role === "assistant" || next.role === "tool",
  );
  const parts = [
    ...opener.parts.slice(opener.parts.findIndex((part) => part.type === "text") + 1),
    ...turn.flatMap((next) => next.parts),
  ];
  return parts.some((part) => part.type === "reasoning" || part.type === "tool");
};

/** The complete opening of a message, before Slack shortens it. */
export const openingText = (message: ConversationMessages[number]) => openingOf(message).opening;

/** The request's first assistant message with text before any tool, which its opening comes from. */
export const openingMessage = (requestId: string, messages: ConversationMessages, ids?: string[]) => {
  for (const message of requestMessages(requestId, messages, ids) ?? []) {
    if (message.role === "user") return;
    if (message.role === "tool") return null;
    if (message.role !== "assistant") continue;
    const { opening, usedTool } = openingOf(message);
    if (opening) return message;
    if (usedTool) return;
  }
};

const endsSentence = (text: string) => /[.!?:)…。！？：）]["'”’）」』)]*$/u.test(text);

const classifyOpening = ({ opening, usedTool, settled }: ReturnType<typeof openingOf>, later: ConversationMessages) => {
  const nextUser = later.findIndex((next) => next.role === "user");
  const rest = nextUser < 0 ? later : later.slice(0, nextUser);
  // Harnesses may put the opening and its first tool call in separate messages.
  const acting = usedTool || rest.some((next) => next.role === "tool" || next.parts.some(isTool));
  // Text is complete once the agent finishes its step or moves on to reasoning, a tool, another message of
  // its own, or the next request. A system message, such as a failed turn's error, says nothing about it.
  const continued = rest.some((next) => next.role === "assistant" || next.role === "tool");
  if (!acting && !settled && !continued && nextUser < 0) return;
  return opening;
};

const isTool = (part: ConversationMessages[number]["parts"][number]) => part.type === "tool";

/** Shortens an opening to one Slack message. */
export const limitOpening = (opening: string) => {
  if (opening.length <= maxSlackMessageLength) return opening;
  return `${opening.slice(0, maxSlackMessageLength - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
};

const openingOf = (message: ConversationMessages[number]) => {
  const firstTool = message.parts.findIndex(isTool);
  const before = message.parts.slice(0, firstTool < 0 ? undefined : firstTool);
  // The opening ends where the agent finishes its step or moves on to reasoning. Later text is progress.
  const firstText = before.findIndex((part) => part.type === "text" && part.text.trim());
  const boundary = before.findIndex(
    (part, index) => firstText >= 0 && index > firstText && (part.type === "step-finish" || part.type === "reasoning"),
  );
  const head = boundary < 0 ? before : before.slice(0, boundary);
  const opening = head
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("")
    .trim();
  const lastText = head.map((part) => part.type === "text").lastIndexOf(true);
  const streaming = boundary < 0 && head.slice(lastText + 1).some((part) => part.type === "loading");
  return { opening, usedTool: firstTool >= 0, settled: boundary >= 0, streaming };
};

/** How long an opening must stay unchanged before it counts as complete without another signal. */
export const openingSettleMs = 5_000;

// Reads the opening, treating text that stayed the same for a while, or that waits for input, as
// complete. Records the latest unsettled opening so a later pass can see whether it changed.
export const readOpening = async (
  ctx: CommandContext,
  id: string,
  receipt: SessionSubmissionReceipt,
  messages: ConversationMessages,
) => {
  const record = await channelSlot(ctx.storage, `reply-plan-opening/${id}`);
  // Only a digest is kept, so a long opening still fits in a record.
  const digestOf = (text: string) => Bun.CryptoHasher.hash("sha256", text, "hex");
  const last = schemaValue<{ schema: 1; digest?: string; seenAt: number }>(record);
  const observed = { text: "" };
  const text = earlyPlanText(
    receipt.requestId,
    messages,
    (opening) => {
      observed.text = opening;
      return last?.digest === digestOf(opening) && Date.now() - last.seenAt >= openingSettleMs;
    },
    receipt.status === "awaiting-input",
    receipt.assistantMessageIds,
  );
  if (text === undefined && observed.text && last?.digest !== digestOf(observed.text))
    await save(ctx.storage, record, { schema: 1, digest: digestOf(observed.text), seenAt: Date.now() });
  return text;
};

const digestOf = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
export const planStepIds = (event: Inbound, requestId: string) => ({
  plan: digestOf([event.conversationId, requestId, "plan"]),
  stoppedNote: digestOf([event.conversationId, requestId, "plan-stopped-note"]),
});

export const planSkipped = (ctx: CommandContext, id: string) => channelSlot(ctx.storage, `reply-plan-skipped/${id}`);

// On recovered transcripts the request marker can be missing. Only use the receipt's
// own assistant messages, and never promote later progress over a missing first step.
function requestMessages(requestId: string, messages: ConversationMessages, ids: string[] = []) {
  const start = messages
    .map((m) => m.role === "user" && (m.sender?.requestId ?? m.harnessRequestId) === requestId)
    .lastIndexOf(true);
  if (!ids.length) return start >= 0 ? messages.slice(start + 1) : undefined;
  const first = start >= 0 ? start + 1 : messages.findIndex((m) => m.role === "assistant" && m.id === ids[0]);
  if (first < 0) return;
  const prefix: ConversationMessages = [];
  let index = 0;
  for (const message of messages.slice(first)) {
    if (message.role === "user") break;
    if (message.role === "assistant" && message.id !== ids[index++]) break;
    prefix.push(message);
  }
  return prefix;
}

// A missing assistant step is not evidence that the request ended on a tool.
export function completedWithTool(receipt: SessionSubmissionReceipt, messages: ConversationMessages) {
  const ids = receipt.assistantMessageIds;
  const turn = requestMessages(receipt.requestId, messages, ids);
  if (!turn || turn.filter((m) => m.role === "assistant").length !== ids.length) return false;
  return turn.some((m) => m.role === "tool" || m.parts.some(isTool));
}

export function separateStep(parts: ConversationMessages[number]["parts"]) {
  let text = false;
  let boundary = false;
  for (const part of parts) {
    if (text && (part.type === "reasoning" || part.type === "step-finish")) boundary = true;
    if (part.type === "text" && part.text.trim()) {
      if (boundary) return true;
      text = true;
    }
  }
  return false;
}
