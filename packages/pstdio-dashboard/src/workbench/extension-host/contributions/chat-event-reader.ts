import type { ChatDraft, ChatRendererSnapshot } from "@pstdio/sdk/extensions";
import { applySessionMessagePatch } from "@pstdio/ui/chat-model";
import { replaceEqualDeep } from "@tanstack/react-query";
import { createChatStreamReader } from "./chat-stream-reader";

export const createChatEventReader = (input: {
  reserve: () => number;
  messages: () => NonNullable<ChatRendererSnapshot["messages"]>;
  merge: (snapshot: ChatRendererSnapshot, issued: number) => void;
  recover: (draft: ChatDraft) => void;
}) => {
  let revision = -1;
  // Query or action results can arrive ahead of the watch. Its indexes always address
  // its own last accepted transcript, even if a newer query is already displayed.
  let transcript: ChatRendererSnapshot["messages"];
  const reader = createChatStreamReader({
    reserve: input.reserve,
    accept: (event, issued) => {
      if (event.revision <= revision) return;
      if ("patch" in event && !transcript)
        throw new Error("A chat stream must send its transcript snapshot before incremental message patches.");
      revision = event.revision;
      if ("recoverDraft" in event) input.recover(event.recoverDraft);
      else if ("snapshot" in event) {
        const { messages } = event.snapshot;
        if (messages) {
          // Reconnects and queue refreshes can replay a complete transcript over the wire.
          transcript = replaceEqualDeep(input.messages(), messages);
          input.merge({ ...event.snapshot, messages: transcript }, issued);
        } else input.merge(event.snapshot, issued);
      } else {
        transcript = applySessionMessagePatch(transcript!, event.patch);
        input.merge({ messages: transcript }, issued);
      }
    },
  });
  return {
    ...reader,
    conflictsWith(messages: NonNullable<ChatRendererSnapshot["messages"]>) {
      return transcript !== undefined && replaceEqualDeep(transcript, messages) !== transcript;
    },
    reset: () => {
      transcript = undefined;
      reader.reset();
    },
    restart: () => {
      revision = -1;
      transcript = undefined;
      reader.reset();
    },
  };
};
