import { Box, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { ChatInput } from "@/components/chat-ui/components/chat-input";
import { createSerializedPromptState } from "@/components/chat-ui/utils/editor-state";
import { createExamples } from "../../create-examples";

const StreamingComposer = (props: { fail?: boolean; slow?: boolean; question?: boolean }) => {
  const { fail, slow, question } = props;
  const [messages, setMessages] = useState<{ text: string; direct: boolean }[]>([]);
  const [streaming, setStreaming] = useState(true);
  const send = async (text: string, direct: boolean) => {
    if (!fail) setMessages((current) => [...current, { text, direct }]);
    if (slow) await new Promise((resolve) => setTimeout(resolve, 1000));
    if (fail) throw new Error("Submission failed");
  };
  return (
    <Box w="full">
      <ChatInput
        defaultState={createSerializedPromptState("Seeded draft")}
        questionPrompt={
          question
            ? {
                questions: [
                  {
                    id: "language",
                    question: "Choose a language",
                    multiple: true,
                    allowCustomAnswer: true,
                    options: [{ label: "TypeScript" }],
                  },
                ],
              }
            : undefined
        }
        streaming={streaming}
        onInterrupt={() => setStreaming(false)}
        onSubmit={(text) => send(text, false)}
        onSubmitNow={streaming ? (text) => send(text, true) : undefined}
      />
      <Text>{streaming ? "Current turn is running" : "Response stopped"}</Text>
      {messages.map((message, index) => (
        <Text key={`${index}-${message.text}`}>
          {message.direct ? "Sent directly" : "Waiting"}: {message.text}
        </Text>
      ))}
    </Box>
  );
};
const meta = {
  component: StreamingComposer,
} satisfies CanvasMeta<typeof StreamingComposer>;
export const QueueWhileRunning: CanvasFrame<typeof meta> = {
  id: "patterns-chat-follow-up-submission--queue-while-running",
};
export const KeepFailedDraft: CanvasFrame<typeof meta> = {
  id: "patterns-chat-follow-up-submission--keep-failed-draft",
  args: { fail: true, slow: true },
};
export const SlowSubmission: CanvasFrame<typeof meta> = {
  id: "patterns-chat-follow-up-submission--slow-submission",
  args: { slow: true },
};
export const KeepFailedQuestionAnswers: CanvasFrame<typeof meta> = {
  id: "patterns-chat-follow-up-submission--keep-failed-question-answers",
  args: { fail: true, slow: true, question: true },
};

export const ChatInputSubmissionExamples = createExamples(meta, {
  QueueWhileRunning,
  KeepFailedDraft,
  SlowSubmission,
  KeepFailedQuestionAnswers,
});
