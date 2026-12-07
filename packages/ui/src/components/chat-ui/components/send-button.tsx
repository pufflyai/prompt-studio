import { Button } from "@ui-sdk/react/button";
import { ArrowUp, Pause } from "lucide-react";
import type { ComponentProps } from "react";
import { Tooltip } from "@/components/primitives/tooltip";

export interface SendButtonProps extends Omit<ComponentProps<typeof Button>, "children"> {
  shortcut?: string;
  title?: string;
  canInterrupt: boolean;
}

export const SendButton = (props: SendButtonProps) => {
  const { title, shortcut, canInterrupt, ...rest } = props;
  const ariaLabel = rest["aria-label"] ?? title;

  const icon = canInterrupt ? (
    <Pause size={16} strokeWidth={2} fill="currentColor" aria-hidden />
  ) : (
    <ArrowUp size={16} strokeWidth={2} aria-hidden />
  );

  const button = (
    <Button
      data-testid="send-message-button"
      data-size="xs"
      data-variant="solid"
      data-icon-button=""
      aria-label={ariaLabel}
      title={title}
      {...rest}
    >
      {icon}
    </Button>
  );

  if (title) {
    const tooltipContent = shortcut ? (
      <>
        {title} <kbd>{shortcut}</kbd>
      </>
    ) : (
      title
    );

    return (
      <Tooltip content={tooltipContent} closeDelay={50}>
        {button}
      </Tooltip>
    );
  }

  return button;
};
