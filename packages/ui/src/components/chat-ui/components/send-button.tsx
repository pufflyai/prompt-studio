import { IconButton, type IconButtonProps, Kbd } from "@chakra-ui/react";
import { CornerLeftUp, Square } from "lucide-react";
import { PaletteShortcut } from "@/components/command-palette/palette-shortcut";
import { Tooltip } from "@/components/primitives/tooltip";

export interface SendButtonProps extends IconButtonProps {
  shortcut?: string;
  directShortcut?: boolean;
  title?: string;
  canInterrupt: boolean;
}

export const SendButton = (props: SendButtonProps) => {
  const { title, shortcut, directShortcut, canInterrupt, ...rest } = props;
  const ariaLabel = rest["aria-label"] ?? title;

  const icon = canInterrupt ? (
    <Square size={12} strokeWidth={2} fill="currentColor" />
  ) : (
    <CornerLeftUp size={16} strokeWidth={2} />
  );

  const button = (
    <IconButton
      data-testid="send-message-button"
      size="xs"
      variant="ghost"
      aria-label={ariaLabel}
      title={title}
      {...rest}
    >
      {icon}
    </IconButton>
  );

  if (title) {
    const tooltipContent = shortcut ? (
      <>
        {title} {directShortcut ? <PaletteShortcut binding="Mod+Enter" /> : <Kbd fontSize="xs">{shortcut}</Kbd>}
        {directShortcut && (
          <div>
            Steer <PaletteShortcut binding="Enter" />
          </div>
        )}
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
