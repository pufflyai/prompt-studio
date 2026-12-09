import { Box, Button } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { ChatPanel } from "@/components/chat-ui/components/chat-panel";
import type { SessionMessage } from "@/components/chat-ui/components/message-types";
import { ChatWorkspaceHub } from "@/components/chat-ui/components/workspace-hub";
import { createExamples } from "../../create-examples";

const meta = {
  component: ChatPanel,
  render: (args) => (
    <Box maxW="chat-content" h="md">
      <ChatPanel {...args} />
    </Box>
  ),
  args: {
    messages: [
      { id: "user", role: "user", parts: [{ type: "text", text: "Summarize the remaining release risks." }] },
      {
        id: "assistant",
        role: "assistant",
        parts: [{ type: "text", text: "Two risks remain: the migration backup and the Windows installer size." }],
      },
    ],
    emptyStateTitle: "No messages",
    emptyStateDescription: "Start a conversation.",
    chatInputPlaceholder: "Reply...",
  },
} satisfies CanvasMeta<typeof ChatPanel>;
type Story = CanvasFrame<typeof meta>;

// Theme comparisons are separate canvas frames: the built-in themes come from the frame's Theme
// menu, and the imported VS Code palettes are frames with their own default theme.
const Default: Story = {};

export const RepeatedPolls: Story = {
  args: {
    messages: Array.from({ length: 3 }, (_, index): SessionMessage[] => [
      { id: `poll-${index}`, role: "user", parts: [{ type: "text", text: "Check for available work." }] },
      {
        id: `error-${index}`,
        role: "system",
        parts: [{ type: "error", errorType: "other", message: "Usage limit reached." }],
      },
    ]).flat(),
  },
};

export const LongUserMessage: Story = {
  args: {
    messages: [
      {
        id: "long-user",
        role: "user",
        parts: [
          {
            type: "text",
            text: Array.from(
              { length: 20 },
              (_, index) => `Release check ${index + 1}: review the result and document any remaining work.`,
            ).join("\n\n"),
          },
        ],
      },
    ],
  },
};

export const WithWorkspace: Story = {
  description: "User message bubbles and the workspace container share the xs radius token.",
  args: {
    workspaceHub: (
      <ChatWorkspaceHub
        workspaceControl={
          <Button size="xs" variant="ghost">
            Workspace
          </Button>
        }
        additions={0}
        deletions={0}
      />
    ),
  },
};

export const DeliveryHandoff: Story = {
  description:
    "A new user turn fades once. Server confirmation and native message replacement keep the same visible row, rich-text renderer and expansion state without replaying it.",
  render: (args) => {
    const [messages, setMessages] = useState<SessionMessage[]>(args.messages);
    const replaceLastUser = (id: string) =>
      setMessages((current) =>
        current.map((message, index) => (index === current.length - 1 ? { ...message, id } : message)),
      );
    return (
      <Box maxW="chat-content" h="md">
        <Button
          onClick={() =>
            setMessages((current) => [
              ...current,
              {
                id: `pending-${current.length}`,
                animationKey: `pending-${current.length}`,
                role: "user",
                parts: [{ type: "text", text: "Check the release risks again." }],
              },
            ])
          }
        >
          Send user message
        </Button>
        <Button onClick={() => replaceLastUser(`saved-${messages.length}`)}>Confirm delivery</Button>
        <Button onClick={() => replaceLastUser(`native-${messages.length}`)}>Receive native message</Button>
        <ChatPanel {...args} conversationKey="delivery-handoff" messages={messages} />
      </Box>
    );
  },
};

export const ChatMessageSurfacesExamples = createExamples(meta, {
  Default,
  RepeatedPolls,
  LongUserMessage,
  WithWorkspace,
  DeliveryHandoff,
});
