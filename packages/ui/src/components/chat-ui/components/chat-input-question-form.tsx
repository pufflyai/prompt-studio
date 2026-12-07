import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import type { ChatInputAction } from "./chat-input-actions";
import {
  buildSkippedQuestionResponse,
  type ChatInputQuestionPrompt,
  type ChatInputQuestionResponse,
  QuestionPromptControls,
  SKIPPED_QUESTION_TEXT,
  toQuestionResponse,
} from "./chat-input-question-prompt";
import { ChatInputToolbar } from "./chat-input-toolbar";
import { useQuestionNavigation } from "./chat-question-navigation";
import { useQuestionPromptState } from "./use-question-prompt-state";

interface ChatInputQuestionFormProps {
  prompt: ChatInputQuestionPrompt;
  actions?: ReactNode;
  disabled: boolean;
  submitDisabled: boolean;
  onSubmit: (text: string, response: ChatInputQuestionResponse) => Promise<void>;
}

/** Key this form by request identity so async requests never share answer state. */
export const ChatInputQuestionForm = (props: ChatInputQuestionFormProps) => {
  const { prompt, actions, disabled, submitDisabled, onSubmit } = props;
  const question = useQuestionPromptState(prompt);
  const navigation = useQuestionNavigation();
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const canRespond = !disabled && !submitDisabled && !submitting;
  const submit = async (skip = false) => {
    if (inFlight.current || !canRespond || (!skip && question.hasMissingRequiredAnswer)) return;
    inFlight.current = true;
    setSubmitting(true);
    const sent = {
      selectedOptions: question.selectedOptionsByQuestion,
      customAnswers: question.customAnswersByQuestion,
    };
    const text = skip ? SKIPPED_QUESTION_TEXT : question.responseText;
    const response = skip ? buildSkippedQuestionResponse(prompt) : toQuestionResponse(prompt, question.buildAnswers());
    question.reset();
    try {
      await onSubmit(text, response);
      // Keep accepted replies locked until native history removes this request.
    } catch {
      question.restore(sent.selectedOptions, sent.customAnswers);
      inFlight.current = false;
      setSubmitting(false);
    }
  };
  return (
    <>
      <QuestionPromptControls
        isEditable={!disabled && !submitting}
        questionPrompt={prompt}
        selectedOptionsByQuestion={question.selectedOptionsByQuestion}
        customAnswersByQuestion={question.customAnswersByQuestion}
        onToggleOption={question.toggleOption}
        onToggleOther={question.toggleOther}
        onCustomAnswerChange={question.setCustomAnswer}
      />
      <ChatInputToolbar
        actions={
          <>
            {prompt.delivery === "async" && navigation ? (
              <Button data-size="xs" data-variant="ghost" disabled={submitting} onClick={navigation.close}>
                Back to message
              </Button>
            ) : null}
            {actions}
          </>
        }
        questionPrompt
        skipDisabled={!canRespond}
        skipTitle="Skip this question and let the agent continue"
        onSkip={() => void submit(true)}
        buttonAction={!canRespond || question.hasMissingRequiredAnswer || !question.responseText ? "none" : "submit"}
        messageTitle="Send answer"
        runAction={(action: ChatInputAction) => {
          if (action === "submit") void submit();
        }}
      />
    </>
  );
};
