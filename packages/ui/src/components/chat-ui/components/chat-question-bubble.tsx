import { ArrowRight } from "lucide-react";
import {
  getQuestionBubbleAnswer,
  getQuestionRequestKey,
  isPendingQuestion,
  parseQuestionPrompt,
} from "../tool-rendering/question-prompt";
import { useQuestionNavigation } from "./chat-question-navigation";
import type { ToolPart } from "./message-types";
import "./chat-transcript.css";

interface ChatQuestionBubbleProps {
  part: ToolPart;
}

export const ChatQuestionBubble = (props: ChatQuestionBubbleProps) => {
  const { part } = props;
  const prompt = parseQuestionPrompt(part.state?.input);
  const navigation = useQuestionNavigation();
  if (!prompt) return null;
  const pending = isPendingQuestion(part);
  const canOpen = pending && Boolean(navigation);
  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-md)", alignItems: "start" }}>
      {prompt.questions.map((question, index) => {
        const answer = getQuestionBubbleAnswer(part, index) ?? question.options[0]?.label ?? "Your answer";
        const expanded =
          navigation?.activeKey === getQuestionRequestKey(part) && navigation?.selection?.index === index;
        return (
          <button
            key={question.id}
            type="button"
            className="pstdio-chat-question"
            data-multiline={question.question.includes("\n") || undefined}
            data-state={pending ? "pending" : "answered"}
            disabled={!canOpen}
            aria-expanded={canOpen ? expanded : undefined}
            aria-label={`${question.question} → ${answer}${canOpen ? ". Open question" : ""}`}
            onClick={() => navigation?.open(part, index)}
          >
            <span data-question-text>{question.question}</span>
            <span data-question-answer-row>
              <ArrowRight aria-hidden="true" />
              <span data-question-answer>{answer}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
};
