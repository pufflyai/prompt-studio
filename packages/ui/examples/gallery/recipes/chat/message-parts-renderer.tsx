import { Box, Stack } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ChatMessage } from "@/components/chat-ui/components/ai-message";
import { MessagePartsRenderer } from "@/components/chat-ui/components/message-parts-renderer";
import type { SessionMessage } from "@/components/chat-ui/components/message-types";
import { getMessageOrigin } from "@/components/chat-ui/components/message-types";
import rawConversationMessages from "@/components/chat-ui/mocks/full-conversation-normalized.json";
import { createExamples } from "../../create-examples";

const conversationMessages = rawConversationMessages as unknown as SessionMessage[];
const hasTextPart = (message: SessionMessage) =>
  (message.parts ?? []).some((part) => part.type === "text" && "text" in part);
const hasReasoningOrToolPart = (message: SessionMessage) =>
  (message.parts ?? []).some((part) => part.type === "reasoning" || part.type === "tool");
const assistantMessageWithRichParts =
  conversationMessages.find((message) => message.role === "assistant" && hasReasoningOrToolPart(message)) ??
  conversationMessages[0];
const userMessageWithText =
  conversationMessages.find((message) => message.role === "user" && hasTextPart(message)) ?? conversationMessages[0];
const assistantMessageWithHiddenTokenUsage: SessionMessage = {
  id: "assistant-token-usage",
  role: "assistant",
  parts: [
    { type: "text", text: "Request completed without exposing provider token metadata." },
    { type: "token_usage", inputTokens: 12840, outputTokens: 912, cacheReadTokens: 6400 },
  ],
};
const sampleImageDataUrl = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="480" height="270" fill="#e8eef7"/><rect x="40" y="105" width="120" height="60" rx="8" fill="#4a6fa5"/><rect x="320" y="105" width="120" height="60" rx="8" fill="#6b8f71"/><path d="M160 135h160" stroke="#333" stroke-width="3"/></svg>',
)}`;
const userMessageWithAttachments: SessionMessage = {
  id: "user-with-attachments",
  role: "user",
  parts: [
    { type: "text", text: "What do you see in these?" },
    { type: "file", fileId: "img-1", filename: "diagram.svg", mediaType: "image/svg+xml", url: sampleImageDataUrl },
    { type: "file", fileId: "doc-1", filename: "notes.txt", mediaType: "text/plain", url: "/files/notes.txt" },
  ],
};
const meta: CanvasMeta<typeof MessagePartsRenderer> = {
  component: MessagePartsRenderer,
};
type Story = CanvasFrame<typeof MessagePartsRenderer>;
const MessagePreview = (props: { message: SessionMessage }) => {
  const { message } = props;
  const from = getMessageOrigin(message.role);
  return (
    <Box maxW="960px" w="full" borderWidth="1px" borderRadius="md" bg="bg" p="md">
      <Stack gap="sm">
        <ChatMessage.Root from={from}>
          <ChatMessage.Content from={from}>
            <MessagePartsRenderer message={message} />
          </ChatMessage.Content>
        </ChatMessage.Root>
      </Stack>
    </Box>
  );
};
export const AssistantReasoningAndToolParts: Story = {
  id: "patterns-chat-message-parts-renderer--assistant-reasoning-and-tool-parts",
  render: () => <MessagePreview message={assistantMessageWithRichParts} />,
};
export const UserTextParts: Story = {
  id: "patterns-chat-message-parts-renderer--user-text-parts",
  render: () => <MessagePreview message={userMessageWithText} />,
};
export const HiddenTokenUsageParts: Story = {
  id: "patterns-chat-message-parts-renderer--hidden-token-usage-parts",
  render: () => <MessagePreview message={assistantMessageWithHiddenTokenUsage} />,
};
export const UserAttachmentParts: Story = {
  id: "patterns-chat-message-parts-renderer--user-attachment-parts",
  render: () => <MessagePreview message={userMessageWithAttachments} />,
};
export const ErrorParts: Story = {
  description:
    "Recorded conversation errors span the message width and remain visible without a dismiss action. Copying their details stays available.",
  id: "patterns-chat-message-parts-renderer--error-parts",
  render: () => (
    <Stack gap="sm">
      <MessagePreview
        message={{
          id: "error-permission",
          role: "system",
          parts: [
            { type: "error", errorType: "permission", message: "Permission denied while reading session output." },
          ],
        }}
      />
      <MessagePreview
        message={{
          id: "error-timeout",
          role: "assistant",
          parts: [{ type: "error", errorType: "timeout", message: "Request timed out after 30s." }],
        }}
      />
      <MessagePreview
        message={{
          id: "error-crash",
          role: "assistant",
          parts: [{ type: "error", errorType: "crash" }],
        }}
      />
      <MessagePreview
        message={{
          id: "error-other",
          role: "assistant",
          parts: [{ type: "error", errorType: "other", message: "Error: Was there a typo in the url or port?" }],
        }}
      />
      <MessagePreview
        message={{
          id: "error-alert",
          role: "system",
          parts: [
            {
              type: "alert",
              status: "error",
              title: "Request failed",
              message: "The provider could not complete this turn.",
            },
          ],
        }}
      />
    </Stack>
  ),
};

export const MessagePartsRendererExamples = createExamples(meta, {
  AssistantReasoningAndToolParts,
  UserTextParts,
  HiddenTokenUsageParts,
  UserAttachmentParts,
  ErrorParts,
});
