import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { ChatPanel } from "@/components/chat-ui/components/chat-panel";
import type { SessionMessage } from "@/components/chat-ui/components/message-types";
import { createExamples } from "../../create-examples";

const MeasuredChatStory = () => {
  const [messages, setMessages] = useState<SessionMessage[]>([]);
  return (
    <Box h="96" w="full" maxW="container.sm">
      <ChatPanel
        messages={messages}
        emptyStateTitle="No messages yet"
        emptyStateDescription="Send a message to start this session."
        chatInputPlaceholder="Reply to the agent..."
        onSubmitMessage={(text) => {
          setMessages((current) => [
            ...current,
            { id: `message-${current.length}`, role: "user", parts: [{ type: "text", text }] },
          ]);
        }}
      />
    </Box>
  );
};
const meta: CanvasMeta<typeof MeasuredChatStory> = {
  component: MeasuredChatStory,
};
export const SendMessage: CanvasFrame<typeof meta> = {
  id: "patterns-chat-measurement--send-message",
};

export const ChatPanelMeasurementExamples = createExamples(meta, { SendMessage });
