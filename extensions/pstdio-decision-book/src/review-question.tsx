import { Button, HStack, IconButton } from "@chakra-ui/react";
import { Tooltip } from "@pstdio/ui";
import { QuestionPromptControls, useQuestionPromptState } from "@pstdio/ui/chat-ui";
import { MarkdownPreview } from "@pstdio/ui/rich-text";
import { Check, MessageCircle, MessageSquareQuote } from "lucide-react";
import { useState } from "react";
import { Section } from "./decision-details";
import type { Decision } from "./decisions";
import { type Answer, type Review, toAnswer, toQuestion } from "./reviews";

interface Props {
  review: Review;
  item: Decision;
  busy: boolean;
  chat?: () => void;
  submit: (answer: Answer) => Promise<void>;
}
export function ReviewQuestion(props: Props) {
  const { review, item, chat, submit } = props;
  const prompt = toQuestion(item, review);
  const form = useQuestionPromptState(prompt);
  const [sending, send] = useState(false);
  const busy = props.busy || sending;
  const answer = async () => {
    send(true);
    try {
      await submit(toAnswer(item, review, form.buildAnswers()[0][0]));
    } catch {
      // The page shows the command error. Keep the answer available for another attempt.
      send(false);
    }
  };
  return (
    <Section icon={MessageSquareQuote} label="Review">
      <MarkdownPreview defaultState={review.context} isEditable={false} fullWidth />
      <QuestionPromptControls
        isEditable={!busy}
        questionPrompt={prompt}
        selectedOptionsByQuestion={form.selectedOptionsByQuestion}
        customAnswersByQuestion={form.customAnswersByQuestion}
        onToggleOption={form.toggleOption}
        onToggleOther={form.toggleOther}
        onCustomAnswerChange={form.setCustomAnswer}
      />
      <HStack justify="end" gap="xs" flexWrap="wrap">
        {chat && (
          <Tooltip content="Discuss in chat">
            <IconButton aria-label="Discuss in chat" size="sm" variant="outline" disabled={busy} onClick={chat}>
              <MessageCircle />
            </IconButton>
          </Tooltip>
        )}
        <Button
          size="sm"
          variant="solid"
          loading={sending}
          disabled={busy || form.hasMissingRequiredAnswer}
          onClick={answer}
        >
          <Check />
          Submit
        </Button>
      </HStack>
    </Section>
  );
}
