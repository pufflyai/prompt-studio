import { Textarea } from "@ui-sdk/react/textarea";
import type { FormEvent, ReactNode } from "react";
import { Checkbox } from "@/components/primitives/checkbox";
import { Radio, RadioGroup } from "@/components/primitives/radio";
import {
  getOwnQuestionValue,
  OTHER_CHOICE_LABEL,
  OTHER_CHOICE_VALUE,
  questionOffersOtherChoice,
} from "./question-choices";
import type { QuestionFormBlockQuestion, TodoListBlockItem } from "./timeline";
import "./chat-tool-blocks.css";

const preventSubmit = (event: FormEvent) => {
  event.preventDefault();
};

interface QuestionFormBlockViewProps {
  questions: QuestionFormBlockQuestion[];
  editable?: boolean;
  selectedOptionsByQuestion?: Record<string, string[]>;
  customAnswersByQuestion?: Record<string, string>;
  onToggleOption?: (question: QuestionFormBlockQuestion, questionIndex: number, optionLabel: string) => void;
  onToggleOther?: (question: QuestionFormBlockQuestion, questionIndex: number) => void;
  onCustomAnswerChange?: (question: QuestionFormBlockQuestion, questionIndex: number, answer: string) => void;
}

const QuestionOptionContent = (props: { option: QuestionFormBlockQuestion["options"][number] }) => {
  const { option } = props;

  return (
    <span className="pstdio-stack" style={{ gap: 0, minWidth: 0 }}>
      <span className="pstdio-question-option-label">{option.label}</span>
      {option.description ? <span className="pstdio-question-option-description">{option.description}</span> : null}
    </span>
  );
};

const QuestionCheckboxOptionRow = (props: {
  option: QuestionFormBlockQuestion["options"][number];
  name: string;
  checked: boolean;
  editable: boolean;
  onToggle: () => void;
}) => {
  const { option, name, checked, editable, onToggle } = props;

  return (
    <Checkbox
      name={name}
      checked={checked}
      readOnly={!editable}
      aria-readonly={editable ? undefined : "true"}
      tabIndex={editable ? undefined : -1}
      style={{ alignItems: "flex-start" }}
      onCheckedChange={editable ? onToggle : undefined}
    >
      <QuestionOptionContent option={option} />
    </Checkbox>
  );
};

const QuestionRadioOptions = (props: {
  question: QuestionFormBlockQuestion;
  questionIndex: number;
  name: string;
  selectedOption?: string;
  otherSelected: boolean;
  editable: boolean;
  onToggleOption?: (question: QuestionFormBlockQuestion, questionIndex: number, optionLabel: string) => void;
  onToggleOther?: (question: QuestionFormBlockQuestion, questionIndex: number) => void;
  otherField?: ReactNode;
}) => {
  const { question, questionIndex, name, selectedOption, otherSelected, editable, onToggleOption, onToggleOther } =
    props;
  const { otherField } = props;
  const hasOtherChoice = questionOffersOtherChoice(question);
  const selectedIndex = question.options.findIndex((option) => option.label === selectedOption);
  const selectedValue = selectedIndex === -1 ? null : String(selectedIndex);

  return (
    <RadioGroup
      name={name}
      value={otherSelected ? OTHER_CHOICE_VALUE : selectedValue}
      readOnly={!editable}
      aria-readonly={editable ? undefined : "true"}
      style={{ gap: "var(--pstdio-space-xs)" }}
      onValueChange={
        editable
          ? (details) => {
              if (!details.value) return;
              if (details.value === OTHER_CHOICE_VALUE) onToggleOther?.(question, questionIndex);
              else onToggleOption?.(question, questionIndex, question.options[Number(details.value)].label);
            }
          : undefined
      }
    >
      {question.options.map((option, optionIndex) => (
        <Radio
          key={option.label}
          value={String(optionIndex)}
          tabIndex={editable ? undefined : -1}
          style={{ alignItems: "flex-start" }}
        >
          <QuestionOptionContent option={option} />
        </Radio>
      ))}
      {hasOtherChoice ? (
        <Radio value={OTHER_CHOICE_VALUE} tabIndex={editable ? undefined : -1} style={{ alignItems: "flex-start" }}>
          <QuestionOptionContent option={{ label: OTHER_CHOICE_LABEL }} />
        </Radio>
      ) : null}
      {otherSelected ? otherField : null}
    </RadioGroup>
  );
};

export const TodoListBlockView = (props: { items: TodoListBlockItem[] }) => {
  const { items } = props;

  return (
    <ul className="pstdio-chat-todo-list">
      {items.map((item, index) => (
        <li key={`${item.label}-${index}`}>
          <Checkbox checked={item.checked} readOnly aria-readonly="true" tabIndex={-1} size="xs">
            <span>{item.label}</span>
          </Checkbox>
        </li>
      ))}
    </ul>
  );
};

interface QuestionFieldsetProps {
  question: QuestionFormBlockQuestion;
  questionIndex: number;
  editable: boolean;
  selectedOptions: string[];
  customAnswer: string | undefined;
  onToggleOption?: (question: QuestionFormBlockQuestion, questionIndex: number, optionLabel: string) => void;
  onToggleOther?: (question: QuestionFormBlockQuestion, questionIndex: number) => void;
  onCustomAnswerChange?: (question: QuestionFormBlockQuestion, questionIndex: number, answer: string) => void;
}

const QuestionOtherField = (props: QuestionFieldsetProps & { hasOtherChoice: boolean }) => {
  const { question, questionIndex, editable, customAnswer, onCustomAnswerChange, hasOtherChoice } = props;
  const editablePlaceholder = hasOtherChoice ? "Type your answer..." : "Answer...";

  return (
    <Textarea
      readOnly={!editable}
      aria-readonly={editable ? undefined : "true"}
      value={customAnswer ?? ""}
      placeholder={editable ? editablePlaceholder : "Answer"}
      aria-label={hasOtherChoice ? `${question.question} (${OTHER_CHOICE_LABEL})` : question.question}
      rows={2}
      className="pstdio-question-answer-input"
      onChange={(event) => onCustomAnswerChange?.(question, questionIndex, event.currentTarget.value)}
    />
  );
};

const QuestionCheckboxOptions = (props: QuestionFieldsetProps & { name: string; otherField: ReactNode }) => {
  const { question, questionIndex, editable, selectedOptions, customAnswer, onToggleOption, onToggleOther } = props;
  const { name, otherField } = props;
  const hasOtherChoice = questionOffersOtherChoice(question);
  const otherSelected = customAnswer !== undefined;

  return (
    <>
      {question.options.map((option) => (
        <QuestionCheckboxOptionRow
          key={option.label}
          option={option}
          name={name}
          checked={selectedOptions.includes(option.label)}
          editable={editable}
          onToggle={() => onToggleOption?.(question, questionIndex, option.label)}
        />
      ))}
      {hasOtherChoice ? (
        <QuestionCheckboxOptionRow
          option={{ label: OTHER_CHOICE_LABEL }}
          name={name}
          checked={otherSelected}
          editable={editable}
          onToggle={() => onToggleOther?.(question, questionIndex)}
        />
      ) : null}
      {otherSelected ? otherField : null}
    </>
  );
};

const QuestionFieldset = (props: QuestionFieldsetProps) => {
  const { question, questionIndex, editable, selectedOptions, customAnswer, onToggleOption, onToggleOther } = props;
  const name = question.id ?? `question-${questionIndex}`;
  const hasOtherChoice = questionOffersOtherChoice(question);
  const otherField = question.allowCustomAnswer ? (
    <QuestionOtherField {...props} hasOtherChoice={hasOtherChoice} />
  ) : null;
  const hasChoices = question.options.length > 0 || hasOtherChoice;

  return (
    <fieldset className="pstdio-question-fieldset">
      <legend>{question.question}</legend>
      {hasChoices && question.multiple ? (
        <QuestionCheckboxOptions {...props} name={name} otherField={otherField} />
      ) : null}
      {hasChoices && !question.multiple ? (
        <QuestionRadioOptions
          question={question}
          questionIndex={questionIndex}
          name={name}
          selectedOption={selectedOptions[0]}
          otherSelected={customAnswer !== undefined}
          editable={editable}
          onToggleOption={onToggleOption}
          onToggleOther={onToggleOther}
          otherField={otherField}
        />
      ) : null}
      {/* Free text with nothing to choose between is not part of a choice group. */}
      {hasChoices ? null : otherField}
    </fieldset>
  );
};

export const QuestionFormBlockView = (props: QuestionFormBlockViewProps) => {
  const {
    questions,
    editable = false,
    selectedOptionsByQuestion = {},
    customAnswersByQuestion = {},
    onToggleOption,
    onToggleOther,
    onCustomAnswerChange,
  } = props;

  return (
    <form className="pstdio-question-form" onSubmit={preventSubmit} aria-label="Question form">
      {questions.map((question, questionIndex) => {
        const name = question.id ?? `question-${questionIndex}`;

        return (
          <QuestionFieldset
            key={name}
            question={question}
            questionIndex={questionIndex}
            editable={editable}
            selectedOptions={getOwnQuestionValue(selectedOptionsByQuestion, name) ?? []}
            customAnswer={getOwnQuestionValue(customAnswersByQuestion, name)}
            onToggleOption={onToggleOption}
            onToggleOther={onToggleOther}
            onCustomAnswerChange={onCustomAnswerChange}
          />
        );
      })}
    </form>
  );
};
