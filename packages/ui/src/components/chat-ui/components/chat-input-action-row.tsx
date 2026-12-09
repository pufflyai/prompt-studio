import { Button, Flex, type SystemStyleObject } from "@chakra-ui/react";
import type { ReactNode } from "react";
import type { ChatInputAction } from "./chat-input-actions";
import { COMPOSER_CONTROL_HEIGHT } from "./composer-constants";
import { SendButton } from "./send-button";

interface ChatInputActionRowProps {
  attachmentActions?: ReactNode;
  /** Model and harness controls. */
  actions?: ReactNode;
  controlsCss?: SystemStyleObject;
  submitActions?: ReactNode;
  buttonAction: ChatInputAction;
  submitLabel?: string;
  submitTitle?: string;
  messageTitle: string;
  runAction: (action: ChatInputAction) => void;
}

/** Attachments, model controls and sending share one row under the message. */
export const ChatInputActionRow = (props: ChatInputActionRowProps) => {
  const { buttonAction, submitLabel, submitTitle, messageTitle, runAction } = props;
  const interrupt = buttonAction === "interrupt";
  const submitButton =
    submitLabel && !interrupt ? (
      <Button size="xs" variant="primary" disabled={buttonAction === "none"} onClick={() => runAction(buttonAction)}>
        {submitLabel}
      </Button>
    ) : (
      <SendButton
        canInterrupt={interrupt}
        title={interrupt ? "Interrupt response" : (submitTitle ?? messageTitle)}
        shortcut={buttonAction === "submit" ? "Enter" : undefined}
        onClick={() => runAction(buttonAction)}
        disabled={buttonAction === "none"}
      />
    );

  return (
    <Flex align="center" gap="2xs" minH={COMPOSER_CONTROL_HEIGHT} mt="xs">
      {props.attachmentActions}
      <Flex className="ps-chat-composer__controls" css={props.controlsCss}>
        {props.actions}
      </Flex>
      <Flex flexShrink={0} align="center" gap="2xs" ms="auto">
        {props.submitActions}
        {submitButton}
      </Flex>
    </Flex>
  );
};
