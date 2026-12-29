import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
export function activityExcerpt(text: string, limit = 4096) {
  const bytes = new TextEncoder().encode(text.slice(0, limit + 1));
  return {
    text: new TextDecoder().decode(bytes.subarray(0, limit), { stream: true }),
    truncated: bytes.length > limit,
  };
}

type Messages = Awaited<ReturnType<ExtensionContextBase["sessions"]["getConversation"]>>["messages"];

export function openingOf(messages: Messages, final?: string, limit?: number) {
  for (const message of messages) {
    if (message.role === "tool") return;
    if (message.role !== "assistant") continue;
    const text = firstText(message);
    if (text === undefined) return;
    if (!text) continue;
    if (text === final?.trim() || text === "NO_SLACK_REPLY") return;
    return {
      id: message.id,
      ...activityExcerpt(text, limit),
      ...(message.createdAt == null ? {} : { createdAt: message.createdAt }),
    };
  }
}

function firstText(message: Messages[number]) {
  let text = "";
  for (const part of message.parts) {
    if (part.type === "tool") {
      if (!text.trim()) return;
      break;
    }
    if (text.trim() && (part.type === "reasoning" || part.type === "step-finish")) break;
    if (part.type === "text") text += part.text;
  }
  text = text.trim();
  return text;
}

export function lastText(parts: Messages[number]["parts"]) {
  let text = "";
  let previous = "";
  for (const part of parts) {
    if (part.type === "reasoning" || part.type === "step-finish") {
      if (text.trim()) previous = text;
      text = "";
    }
    if (part.type === "text") text += part.text;
  }
  return text.trim() ? text : previous;
}
