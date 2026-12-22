import type { EventStore, JsonPatch, SessionMessage } from "pst-api-contracts";
import { applyConversationPatch, normalizeConversationPatch, normalizeMessageResults } from "pst-api-contracts";
import { createPromptSenders } from "./session-prompt-senders";

// The bounded delivery log is deliberately not used to reconstruct conversation state.
export const createSessionConversation = (
  events: EventStore & { close(): void },
  initialMessages: SessionMessage[] = [],
  changed?: (patch: JsonPatch) => void,
) => {
  let messages = initialMessages.map(normalizeMessageResults);
  const senders = createPromptSenders();
  let closed = false;
  return {
    attributeRecoveredPrompt: senders.attributeRecoveredPrompt,
    attributePrompt: (prompt: string, sender: SessionMessage["sender"], deliveryId?: string, afterTurn?: number) =>
      senders.attributePrompt(messages, prompt, sender, deliveryId, afterTurn),
    get closed() {
      return closed;
    },
    push(patch: JsonPatch) {
      if (closed) throw new Error("Conversation is closed");
      patch = senders.apply(messages, normalizeConversationPatch(patch));
      messages = applyConversationPatch(messages, patch);
      events.push(patch);
      changed?.(patch);
    },
    getMessages: () => [...messages],
    get messageCount() {
      return messages.length;
    },
    snapshotAndSubscribe(options?: { replayConversation?: boolean }) {
      const iterator = events
        .subscribe({
          replayConversation: options?.replayConversation,
          conversationSnapshot: () => ({ op: "replace", path: "/messages", value: [...messages] }),
        })
        [Symbol.asyncIterator]();
      return { messages: [...messages], stream: { [Symbol.asyncIterator]: () => iterator } };
    },
    close() {
      closed = true;
      events.close();
    },
  };
};

export type SessionConversation = ReturnType<typeof createSessionConversation>;
