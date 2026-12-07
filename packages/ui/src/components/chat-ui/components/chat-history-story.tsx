import { Button } from "@chakra-ui/react";
import { useState } from "react";
import { ChatPanel } from "./chat-panel";
import type { SessionMessage } from "./message-types";
export const PromptHistoryPanel = (props: { prompts?: string[]; pendingPrompt?: string }) => {
  const { prompts = ["Explain the project", "Show the next steps", "Summarize the plan"] } = props;
  const { pendingPrompt } = props;
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<SessionMessage[]>(
    prompts.map((text, index) => ({ id: String(index), role: "user", parts: [{ type: "text", text }] })),
  );
  return (
    <div style={{ width: "100%", height: "600px" }}>
      <ChatPanel
        conversationKey="prompt-history"
        messages={messages}
        historyMessages={
          pendingPrompt
            ? [...messages, { id: "accepted", role: "user", parts: [{ type: "text", text: pendingPrompt }] }]
            : messages
        }
        queuedFollowUps={pendingPrompt ? [{ id: "accepted", prompt: pendingPrompt, sending: true }] : []}
        chatInputDefaultValue={draft}
        onChatInputChange={setDraft}
        emptyStateTitle="Start a conversation"
        emptyStateDescription="Send a prompt"
        chatInputPlaceholder="Use Arrow Up to recall a prompt"
        onSubmitMessage={(text) =>
          setMessages((current) => [
            ...current,
            { id: String(current.length), role: "user", parts: [{ type: "text", text }] },
          ])
        }
      />
    </div>
  );
};
export const PromptHistoryResetPanel = () => {
  const [conversation, setConversation] = useState(0);
  const [prompt, setPrompt] = useState("Original prompt");
  return (
    <div style={{ width: "100%", height: "600px" }}>
      <Button onClick={() => setConversation((value) => value + 1)}>Switch conversation</Button>
      <Button onClick={() => setPrompt("Updated prompt")}>Update history</Button>
      <ChatPanel
        conversationKey={String(conversation)}
        messages={[{ id: "same-first-message", role: "user", parts: [{ type: "text", text: prompt }] }]}
        emptyStateTitle="Start a conversation"
        emptyStateDescription="Send a prompt"
        chatInputPlaceholder="Use Arrow Up to recall a prompt"
      />
    </div>
  );
};
