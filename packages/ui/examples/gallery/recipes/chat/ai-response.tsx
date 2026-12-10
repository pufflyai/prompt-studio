import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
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
const meta: CanvasMeta<typeof Response> = {
  component: Response,
};
type Story = CanvasFrame<typeof Response>;
export const AssistantResponse: Story = {
  id: "patterns-chat-ai-response--assistant-response",
  args: {
    children: assistantResponseForStory,
    height: "auto",
  },
};
export const UserPromptAsContent: Story = {
  id: "patterns-chat-ai-response--user-prompt-as-content",
  args: {
    children: userPromptForStory,
    height: "auto",
  },
};

export const AiResponseExamples = createExamples(meta, { AssistantResponse, UserPromptAsContent });
