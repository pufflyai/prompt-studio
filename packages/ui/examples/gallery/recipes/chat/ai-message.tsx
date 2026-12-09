import { Box, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ChatMessage } from "@/components/chat-ui/components/ai-message";
import { Response } from "@/components/chat-ui/components/ai-response";
import type { SessionMessage } from "@/components/chat-ui/components/message-types";
import rawConversationMessages from "@/components/chat-ui/mocks/full-conversation-normalized.json";
import { createExamples } from "../../create-examples";

const conversationMessages = rawConversationMessages as unknown as SessionMessage[];
const firstPartText = (message: SessionMessage) => {
  return message.parts?.find((part) => part.type === "text" && "text" in part)?.text;
};
const userPromptForStory =
  conversationMessages
    .filter((message) => message.role === "user")
    .map(firstPartText)
    .find(Boolean) ?? "No user message available.";
const assistantResponseForStory =
  conversationMessages
    .filter((message) => message.role === "assistant")
    .map(firstPartText)
    .find((text) => typeof text === "string" && text.length > 0) ?? "No assistant message available.";
const meta: CanvasMeta<typeof ChatMessage.Root> = {
  component: ChatMessage.Root,
};
type Story = CanvasFrame<typeof ChatMessage.Root>;
const MessagePreview = () => {
  return (
    <Box maxW="960px" w="full" borderWidth="1px" borderRadius="md" bg="bg" p="md">
      <Stack gap="sm">
        <ChatMessage.Root from="user">
          <ChatMessage.Content from="user">
            <Response height="auto">{userPromptForStory}</Response>
          </ChatMessage.Content>
        </ChatMessage.Root>

        <ChatMessage.Root from="assistant">
          <ChatMessage.Content from="assistant">
            <Response height="auto">{assistantResponseForStory}</Response>
          </ChatMessage.Content>
        </ChatMessage.Root>
      </Stack>
    </Box>
  );
};
export const UserAndAssistant: Story = {
  id: "patterns-chat-ai-message--user-and-assistant",
  render: () => <MessagePreview />,
};

export const AiMessageExamples = createExamples(meta, { UserAndAssistant });
