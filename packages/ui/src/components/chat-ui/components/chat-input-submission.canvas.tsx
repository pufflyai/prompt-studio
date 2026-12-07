import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { createSerializedPromptState } from "../utils/editor-state";
import { ChatInput } from "./chat-input";

const StreamingComposer = (props: { fail?: boolean; slow?: boolean; question?: boolean }) => {
  const { fail, slow, question } = props;
  const [messages, setMessages] = useState<string[]>([]);
  const [streaming, setStreaming] = useState(true);
  const [pending, setPending] = useState(false);
  return (
    <div style={{ width: "100%" }}>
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
        onSubmit={async (text) => {
          setPending(true);
          if (!fail) setMessages((current) => [...current, text]);
          if (slow) await new Promise((resolve) => setTimeout(resolve, 1000));
          setPending(false);
          if (fail) throw new Error("Submission failed");
        }}
      />
      <p>{pending ? "Sending" : "Ready"}</p>
      <p>{streaming ? "Current turn is running" : "Response stopped"}</p>
      {messages.map((message, index) => (
        <p key={`${index}-${message}`}>Waiting: {message}</p>
      ))}
    </div>
  );
};
const meta = {
  title: "UI V1/Design system/Patterns/Chat/Follow-up submission",
  component: StreamingComposer,
} satisfies CanvasMeta<typeof StreamingComposer>;
export default meta;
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
