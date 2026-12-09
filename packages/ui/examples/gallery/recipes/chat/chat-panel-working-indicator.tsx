import { Box, Button, HStack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { ChatPanel, type ChatPanelProps } from "@/components/chat-ui/components/chat-panel";
import type { SessionMessage } from "@/components/chat-ui/components/message-types";
import { createExamples } from "../../create-examples";

const meta: CanvasMeta<typeof ChatPanel> = {
  component: ChatPanel,
  render: (args) => (
    <Box w="xl" h="xl">
      <ChatPanel {...args} />
    </Box>
  ),
  args: {
    conversationKey: "work-timer",
    messages: [{ id: "request", role: "user", parts: [{ type: "text", text: "Complete the task." }] }],
    streaming: true,
    emptyStateTitle: "No messages",
    emptyStateDescription: "Start a conversation.",
    chatInputPlaceholder: "Reply...",
  },
};
type Story = CanvasFrame<typeof ChatPanel>;
export const WithoutAnchor: Story = {
  id: "patterns-chat-chat-panel-working-indicator--without-anchor",
};
const activityMessages = {
  Thinking: [],
  "Running tools": [
    {
      id: "commands",
      role: "assistant",
      parts: [
        {
          type: "tool",
          tool: "shell",
          status: "completed",
          state: { input: { command: "cat README.md", description: "Read README.md" }, output: "Project overview" },
        },
        {
          type: "tool",
          tool: "shell",
          status: "running",
          state: { input: { command: "ls packages", description: "Listing packages" } },
        },
      ],
    },
  ],
  Responding: [
    {
      id: "reply",
      role: "assistant",
      parts: [{ type: "text", text: "The project exposes a shared UI library and an extension SDK." }],
    },
  ],
} satisfies Record<string, SessionMessage[]>;

const ActivityExample = (args: ChatPanelProps) => {
  const [activity, setActivity] = useState<keyof typeof activityMessages>("Thinking");
  const [startedAt] = useState(Date.now);
  return (
    <Box w="xl">
      <HStack mb="sm">
        {(Object.keys(activityMessages) as Array<keyof typeof activityMessages>).map((name) => (
          <Button
            key={name}
            size="xs"
            variant="outline"
            aria-pressed={activity === name}
            onClick={() => setActivity(name)}
          >
            {name}
          </Button>
        ))}
      </HStack>
      <Box h="xl">
        <ChatPanel
          {...args}
          messages={[...args.messages, ...activityMessages[activity]]}
          streamingStartedAt={startedAt}
        />
      </Box>
    </Box>
  );
};

export const AnchoredRun: Story = {
  id: "patterns-chat-chat-panel-working-indicator--anchored-run",
  render: (args) => <ActivityExample {...args} />,
};

const history: SessionMessage[] = [
  { id: "request", role: "user", parts: [{ type: "text", text: "Review the workspace." }] },
  ...Array.from(
    { length: 10 },
    (_, index): SessionMessage => ({
      id: `review-${index}`,
      role: "assistant",
      parts: [
        { type: "text", text: `Review note ${index + 1}. ${"I compared the workspace with the plan. ".repeat(9)}` },
      ],
    }),
  ),
];

const UnreadExample = (args: ChatPanelProps) => {
  const [updates, setUpdates] = useState<SessionMessage[]>([]);
  const addReply = () =>
    setUpdates((current) => [
      ...current,
      {
        id: `reply-${current.length}`,
        role: "assistant",
        parts: [{ type: "text", text: `New reply ${current.length + 1}` }],
      },
    ]);
  const addCommands = () =>
    setUpdates((current) => [
      ...current,
      {
        id: `commands-${current.length}`,
        role: "assistant",
        parts: [
          { type: "tool", tool: "shell", status: "completed", state: { input: { command: "ls" } } },
          { type: "tool", tool: "shell", status: "completed", state: { input: { command: "pwd" } } },
        ],
      },
    ]);
  return (
    <Box w="xl">
      <HStack mb="sm">
        <Button size="xs" onClick={addReply}>
          Append reply
        </Button>
        <Button size="xs" onClick={addCommands}>
          Append commands
        </Button>
      </HStack>
      <Box h="xl">
        <ChatPanel
          {...args}
          conversationKey="working-while-reading"
          messages={[...history, ...updates]}
          workspaceHub={<Text textStyle="label/S/regular">Project folder</Text>}
        />
      </Box>
    </Box>
  );
};

export const UnreadWhileWorking: Story = {
  id: "patterns-chat-chat-panel-working-indicator--unread-while-working",
  render: (args) => <UnreadExample {...args} />,
};

export const ChatPanelWorkingIndicatorExamples = createExamples(meta, {
  WithoutAnchor,
  AnchoredRun,
  UnreadWhileWorking,
});
