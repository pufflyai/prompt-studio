import { Button } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { ChatInputQuestionPrompt } from "./chat-input-question-prompt";
import { ChatPanel } from "./chat-panel";

const meta: CanvasMeta<typeof ChatPanel> = {
  title: "UI V1/Design system/Patterns/Chat/Question navigation",
  component: ChatPanel,
};
export default meta;
type Story = CanvasFrame<typeof ChatPanel>;
const questionPrompt: ChatInputQuestionPrompt = {
  questions: [
    {
      id: "greeting",
      question: "Choose a greeting",
      options: [{ label: "Hello" }, { label: "Hi" }],
      required: true,
      allowCustomAnswer: true,
    },
    {
      id: "audience",
      question: "Choose an audience",
      options: [{ label: "World" }, { label: "Team" }],
      required: true,
      allowCustomAnswer: true,
    },
    {
      id: "constraints",
      question: "Select constraints",
      options: [{ label: "Keep API stable" }, { label: "Add tests" }],
      multiple: true,
      required: true,
    },
    {
      id: "delivery",
      question: "Choose delivery",
      options: [{ label: "Now" }, { label: "Later" }],
      required: true,
    },
  ],
};
export const FirstRadioChoiceAdvances: Story = {
  id: "patterns-chat-question-navigation--first-radio-choice-advances",
  render: () => (
    <div style={{ width: "32rem", height: "24rem" }}>
      <ChatPanel
        chatInputPlaceholder="Write a prompt"
        emptyStateDescription="Send a prompt"
        messages={[]}
        emptyStateTitle="Question navigation"
        chatInputQuestionPrompt={questionPrompt}
        actions={
          <Button size="xs" variant="ghost">
            gpt-6.1-sol
          </Button>
        }
        onSubmitMessage={() => {}}
      />
    </div>
  ),
};
export const KeyboardRadioChoiceAdvances: Story = {
  id: "patterns-chat-question-navigation--keyboard-radio-choice-advances",
  ...FirstRadioChoiceAdvances,
};
export const StepTooltipFollowsStep: Story = {
  id: "patterns-chat-question-navigation--step-tooltip-follows-step",
  ...FirstRadioChoiceAdvances,
};
