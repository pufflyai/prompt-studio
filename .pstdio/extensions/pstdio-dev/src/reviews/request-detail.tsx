import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { type ChatInputQuestionPrompt, QuestionPromptControls, useQuestionPromptState } from "@pstdio/ui/chat-ui";
import { Check } from "lucide-react";
import { useState } from "react";
import { Markdown } from "./activity";
import type { RequestQuestion, RequestResponse, TicketRequest } from "./types";

// The shared form tells choices apart by label, so number them when labels repeat.
const choices = ({ input }: RequestQuestion) => {
  if (input.kind === "text") return [];
  const unique = new Set(input.options.map(({ label }) => label)).size === input.options.length;
  return input.options.map(({ id, label }, i) => ({ id, label: unique ? label : `${i + 1}. ${label}` }));
};

const promptFor = ({ id, request }: TicketRequest): ChatInputQuestionPrompt => ({
  questions: (request.kind === "decision" ? request.questions : []).map((question) => ({
    id: `${id}:${question.id}`,
    question: question.label,
    required: question.required,
    multiple: question.input.kind === "multiple-choice",
    allowCustomAnswer: question.input.kind === "text",
    options: choices(question).map(({ label }) => ({ label })),
  })),
});

const responseFor = ({ request }: TicketRequest, picked: string[][]): RequestResponse => {
  if (request.kind === "task") return { confirmed: true };
  const answers: Record<string, string | string[]> = {};
  for (const [index, question] of request.questions.entries()) {
    const values = picked[index] ?? [];
    if (!values.length) continue;
    const options = choices(question);
    const ids = values.map((label) => options.find((option) => option.label === label)?.id ?? label);
    answers[question.id] = question.input.kind === "multiple-choice" ? ids : ids[0]!;
  }
  return { answers };
};

interface Props {
  request: TicketRequest;
  saving: boolean;
  onAnswer: (response: RequestResponse) => Promise<void>;
  onOpen?: (url: string) => void;
}

export const RequestDetail = (props: Props) => {
  const { request, saving, onAnswer, onOpen } = props;
  // A stable prompt keeps the draft answer while the queue refreshes.
  const [prompt] = useState(() => promptFor(request));
  const form = useQuestionPromptState(prompt);
  const [error, setError] = useState("");
  const submit = async () => {
    setError("");
    try {
      await onAnswer(responseFor(request, form.buildAnswers()));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save your answer. Try again.");
    }
  };
  return (
    <Stack p="md" gap="md" maxW="3xl">
      <Markdown text={request.instructions} onOpen={onOpen} />
      {prompt.questions.length > 0 && (
        <QuestionPromptControls
          isEditable={!saving}
          questionPrompt={prompt}
          selectedOptionsByQuestion={form.selectedOptionsByQuestion}
          customAnswersByQuestion={form.customAnswersByQuestion}
          onToggleOption={form.toggleOption}
          onToggleOther={form.toggleOther}
          onCustomAnswerChange={form.setCustomAnswer}
        />
      )}
      {error && (
        <Text role="alert" color="fg.error">
          {error}
        </Text>
      )}
      <HStack justify="end">
        <Button size="sm" variant="primary" loading={saving} disabled={form.hasMissingRequiredAnswer} onClick={submit}>
          <Check /> {request.request.kind === "task" ? "Confirm completed" : "Submit answer"}
        </Button>
      </HStack>
    </Stack>
  );
};
