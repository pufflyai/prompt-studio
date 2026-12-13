interface ChatInputActionState {
  canInterrupt: boolean;
  /** False while the runtime cannot accept a message, for example without a model. */
  canSubmit: boolean;
  hasQuestionPrompt: boolean;
  isDisabled: boolean;
  streaming: boolean;
  text: string;
  hasAttachments?: boolean;
}

export type ChatInputAction = "interrupt" | "none" | "submit";

const hasMessage = (state: ChatInputActionState) => state.text.trim().length > 0 || state.hasAttachments;

export const resolveChatInputKeyboardAction = (state: ChatInputActionState): ChatInputAction => {
  const { canSubmit, isDisabled } = state;
  if (isDisabled || !canSubmit || !hasMessage(state)) return "none";
  return "submit";
};

export const resolveChatInputButtonAction = (state: ChatInputActionState): ChatInputAction => {
  const { canInterrupt, canSubmit, hasQuestionPrompt, isDisabled, streaming } = state;
  if (isDisabled) return "none";
  if (canSubmit && hasMessage(state)) return "submit";
  if (streaming && !hasQuestionPrompt) return canInterrupt ? "interrupt" : "none";
  return "none";
};
