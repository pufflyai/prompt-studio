import { Box, Button, Stack } from "@chakra-ui/react";
import { useState } from "react";
import { ChatPanel } from "@/components/chat-ui/components/chat-panel";
import type { ChatMessagePart, SessionMessage } from "@/components/chat-ui/components/message-types";
import { createExamples } from "../../create-examples";

const activity = Array.from({ length: 200 }, (_, index): ChatMessagePart[] => [
  {
    type: "reasoning",
    text: `Reasoning step ${index + 1}. I reviewed the available files and checked the results before continuing to the next step.`,
  },
  {
    type: "tool",
    tool: "bash",
    callId: `call-${index + 1}`,
    status: "completed",
    state: { input: { command: `ls src/step-${index + 1}` }, output: `Found module ${index + 1}` },
  },
]);
const answer = { type: "text", text: "The review is complete." } as const;
const messages = (oneMessage: boolean): SessionMessage[] => [
  { id: "prompt", role: "user", parts: [{ type: "text", text: "Review the workspace." }] },
  ...(oneMessage
    ? []
    : activity.map((parts, index): SessionMessage => ({ id: `activity-${index}`, role: "assistant", parts }))),
  { id: "answer", role: "assistant", parts: oneMessage ? [...activity.flat(), answer] : [answer] },
];

const meta = {
  fullscreen: true,
};

export const LongActivity = () => {
  const [oneMessage, setOneMessage] = useState(false);
  return (
    <Stack w="900px" maxW="full" gap="sm" align="start">
      <Button size="xs" onClick={() => setOneMessage((current) => !current)}>
        {oneMessage ? "Replay separate messages" : "Replay one message"}
      </Button>
      <Box display="flex" w="full" h="1000px">
        <ChatPanel
          conversationKey={oneMessage ? "single" : "separate"}
          messages={messages(oneMessage)}
          hideComposer
          emptyStateTitle="No messages"
          emptyStateDescription="Send a message."
          chatInputPlaceholder="Reply..."
        />
      </Box>
    </Stack>
  );
};

const repeatedMessageHistory: SessionMessage[] = [
  ...messages(false).slice(0, 40),
  { id: "progress", role: "assistant", parts: [{ type: "text", text: "The workspace is ready." }] },
  { id: "report", role: "assistant", parts: [{ type: "text", text: "The review is complete." }] },
  { id: "restored-prompt", role: "user", parts: [{ type: "text", text: "Summarize the review." }] },
  {
    id: "progress",
    role: "assistant",
    parts: [{ type: "text", text: "The workspace is ready. Here is what I found." }],
  },
  {
    id: "report",
    role: "assistant",
    parts: [
      { type: "text", text: "The review is complete." },
      { type: "text", text: Array.from({ length: 10 }, (_, index) => `- Finding ${index + 1} is ready.`).join("\n") },
      { type: "text", text: "| Check | Result |\n| --- | --- |\n| Workspace | Ready |" },
    ],
  },
];

export const RepeatedMessageHistory = () => (
  <Box display="flex" w="760px" maxW="full" h="720px">
    <ChatPanel
      conversationKey="repeated-message-history"
      messages={repeatedMessageHistory}
      hideComposer
      emptyStateTitle="No messages"
      emptyStateDescription="Send a message."
      chatInputPlaceholder="Reply..."
    />
  </Box>
);

const narrowConversation: SessionMessage[] = [
  {
    id: "review",
    role: "assistant",
    parts: [
      {
        type: "reasoning",
        text: Array.from({ length: 40 }, (_, i) => `Checking module ${i + 1}. Reviewing the latest changes.`).join(
          "\n\n",
        ),
      },
      {
        type: "text",
        text: [
          "| Project | Branch | Owner | Platform | Checks | Issues | Reviewer | Decision |",
          "| --- | --- | --- | --- | --- | --- | --- | --- |",
          "| Dashboard | main | Alex | Linux | 40 | 0 | Morgan | Approved |",
        ].join("\n"),
      },
    ],
  },
];

const NarrowConversation = () => (
  <Box display="flex" w="360px" maxW="full" h="480px">
    <ChatPanel
      conversationKey="narrow"
      messages={narrowConversation}
      hideComposer
      emptyStateTitle="No messages"
      emptyStateDescription="Send a message."
      chatInputPlaceholder="Reply..."
    />
  </Box>
);

export const ChatPanelLongActivityExamples = createExamples(meta, {
  LongActivity,
  RepeatedMessageHistory,
  NarrowConversation,
});
