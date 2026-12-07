import { Button } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import type { ChatInputQuestionResponse } from "./chat-input-question-prompt";
import { ChatPanel } from "./chat-panel";

const meta: CanvasMeta<typeof ChatPanel> = {
  title: "UI V1/Design system/Patterns/Chat/Chat panel/Question identity",
  component: ChatPanel,
};
export default meta;
type Story = CanvasFrame<typeof ChatPanel>;
function RepeatedQuestion() {
  const [request, setRequest] = useState(1);
  const [submitted, setSubmitted] = useState<ChatInputQuestionResponse>();
  return (
    <div className="pstdio-stack" style={{ height: "600px", gap: "var(--pstdio-space-xl)" }}>
      <Button
        onClick={() => {
          setRequest((current) => current + 1);
          setSubmitted(undefined);
        }}
      >
        Ask again
      </Button>
      <p>{submitted ? JSON.stringify(submitted) : `Request ${request}`}</p>
      <div style={{ flex: "1", minHeight: 0 }}>
        <ChatPanel
          messages={[]}
          streaming={false}
          emptyStateTitle="Choose an audience"
          emptyStateDescription="Each request has its own question identity."
          chatInputPlaceholder="Answer the question..."
          chatInputQuestionPrompt={{
            callId: `request-${request}`,
            questions: [
              { id: "audience", question: "Who is it for?", options: [], required: true, allowCustomAnswer: true },
            ],
          }}
          onSubmitMessage={async (_text, _attachments, response) => {
            setSubmitted(response);
          }}
        />
      </div>
    </div>
  );
}
export const RepeatedRequest: Story = {
  id: "chat-chatpanel-question-identity--repeated-request",
  render: () => <RepeatedQuestion />,
};
function AsyncQuestions() {
  const [messages, setMessages] = useState<import("./message-types").SessionMessage[]>([]);
  const ask = (callId: string, question: string, options: string[]) =>
    setMessages((current) => [
      ...current,
      {
        id: callId,
        role: "assistant",
        parts: [
          {
            type: "tool",
            tool: "question",
            callId,
            status: "pending",
            state: { input: { questions: [{ question, options, custom: true }] } },
          },
        ],
      },
    ]);
  return (
    <div className="pstdio-stack" style={{ height: "600px", gap: "var(--pstdio-space-xl)" }}>
      <div className="pstdio-stack" style={{ flexDirection: "row" }}>
        <Button onClick={() => ask("first", "Which language?", ["TypeScript", "Python"])}>Ask first</Button>
        <Button onClick={() => ask("second", "Which validation?", ["Browser", "Native"])}>Ask another</Button>
      </div>
      <ChatPanel
        chatInputPlaceholder="Write a prompt"
        messages={messages}
        emptyStateTitle="Release workflow"
        emptyStateDescription=""
        chatInputDefaultValue="Keep this unsent draft"
        attachedResources={["draft.txt"]}
        attachmentList={<p>draft.txt</p>}
        onSubmitMessage={async (_text, attachments, response) => {
          if (attachments.length) throw Error("A question answer must not contain draft files");
          setMessages((current) =>
            current.map((message) => ({
              ...message,
              parts: message.parts.map((part) =>
                part.type === "tool" && part.callId === response?.callId
                  ? { ...part, status: "completed", state: { ...part.state, metadata: { answers: response?.answers } } }
                  : part,
              ),
            })),
          );
        }}
      />
    </div>
  );
}
export const QueuedRequests: Story = {
  id: "chat-chatpanel-question-identity--queued-requests",
  render: () => <AsyncQuestions />,
};
