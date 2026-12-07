import { HStack } from "@chakra-ui/react";
import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import type { ChatInputAction } from "./chat-input-actions";
import { COMPOSER_CONTROL_HEIGHT } from "./composer-constants";
import { SendButton } from "./send-button";

interface ChatInputToolbarProps {
  actions?: ReactNode;
  submitActions?: ReactNode;
  questionPrompt: boolean;
  skipDisabled: boolean;
  skipTitle: string;
  onSkip: () => void;
  buttonAction: ChatInputAction;
  submitTitle?: string;
  submitLabel?: string;
  messageTitle: string;
  runAction: (action: ChatInputAction) => void;
}
export const ChatInputToolbar = (props: ChatInputToolbarProps) => {
  const {
    actions,
    submitActions,
    questionPrompt,
    skipDisabled,
    skipTitle,
    onSkip,
    buttonAction,
    submitTitle,
    submitLabel,
    messageTitle,
    runAction,
  } = props;
  return (
    <HStack gap="1" minH={COMPOSER_CONTROL_HEIGHT} align="center">
      <ScrollArea showVerticalScrollbar={false} showHorizontalScrollbar style={{ flex: 1, minWidth: 0 }}>
        <HStack gap="1" width="max-content" minH={COMPOSER_CONTROL_HEIGHT}>
          {actions}
        </HStack>
      </ScrollArea>
      {submitActions}
      {questionPrompt ? (
        <Button
          data-size="xs"
          className="pstdio-action-quiet"
          disabled={skipDisabled}
          title={skipTitle}
          onClick={onSkip}
        >
          Skip
        </Button>
      ) : null}
      {submitLabel && buttonAction !== "interrupt" ? (
        <Button
          data-size="xs"
          data-variant="solid"
          disabled={buttonAction === "none"}
          onClick={() => runAction(buttonAction)}
        >
          {submitLabel}
        </Button>
      ) : (
        <SendButton
          canInterrupt={buttonAction === "interrupt"}
          title={buttonAction === "interrupt" ? "Interrupt response" : (submitTitle ?? messageTitle)}
          shortcut={buttonAction === "submit" ? "Enter" : undefined}
          onClick={() => runAction(buttonAction)}
          disabled={buttonAction === "none"}
        />
      )}
    </HStack>
  );
};
