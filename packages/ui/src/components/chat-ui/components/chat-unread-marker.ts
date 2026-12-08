import { createContext } from "react";
import type { ChatMessageRow } from "./chat-message-rows";
import { getChatRowSourceIds } from "./chat-visibility-sources";
import type { SessionMessage } from "./message-types";

interface ChatUnreadMarker {
  readThrough?: string;
  readParts?: number;
  newRowKey?: string;
}

export const ChatUnreadRowContext = createContext<string | undefined>(undefined);

const messageKey = (message: SessionMessage) =>
  message.delivery !== "unsent" ? (message.animationKey ?? message.id) : undefined;

export const advanceChatUnreadMarker = (
  previous: ChatUnreadMarker,
  messages: SessionMessage[],
  rows: ChatMessageRow[],
  caughtUp: boolean,
): ChatUnreadMarker => {
  const readIndex =
    caughtUp || previous.readThrough === undefined
      ? -1
      : messages.findLastIndex((message) => messageKey(message) === previous.readThrough);
  const tail = messages.findLast(messageKey);
  const readThrough = readIndex < 0 ? tail && messageKey(tail) : previous.readThrough;
  const readParts = readIndex < 0 ? tail?.parts.length : previous.readParts;
  let newRowKey: string | undefined;
  if (readIndex >= 0) {
    const readMessage = messages[readIndex];
    const continuedParts = new Set(readMessage.parts.slice(readParts ?? readMessage.parts.length));
    const arrivals = messages.slice(readIndex + 1).filter((message) => message.delivery !== "unsent");
    if (continuedParts.size || arrivals.length) {
      const unreadIds = new Set(arrivals.map((message) => message.id));
      const sourceIds = getChatRowSourceIds(arrivals);
      newRowKey = rows.find((row) => {
        if (row.type === "response" && row.partRange && continuedParts.has(row.message.parts[row.partRange.start]))
          return true;
        return sourceIds(row).some((id) => unreadIds.has(id));
      })?.key;
    }
  }
  if (readThrough === previous.readThrough && readParts === previous.readParts && newRowKey === previous.newRowKey)
    return previous;
  return { readThrough, readParts, newRowKey };
};
