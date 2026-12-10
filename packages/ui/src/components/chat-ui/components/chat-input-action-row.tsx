import { Button, Flex, IconButton, Stack, type SystemStyleObject } from "@chakra-ui/react";
import { Ellipsis } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import { ScopedPopover as Popover } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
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

/**
 * Whether the controls no longer fit their row. While they are shown, their natural width is measured against the
 * room they have; once collapsed, the row must grow back to the width they last needed before they return.
 */
const useCollapsedControls = (hasActions: boolean) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const neededRowWidth = useRef(0);
  const [collapsed, setCollapsed] = useState(false);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row || !hasActions) return;
    const content = contentRef.current;
    const measure = () => {
      if (collapsed) {
        if (row.clientWidth >= neededRowWidth.current) setCollapsed(false);
        return;
      }
      const overflow = content!.offsetWidth - slotRef.current!.clientWidth;
      if (overflow <= 0) return;
      neededRowWidth.current = row.clientWidth + overflow;
      setCollapsed(true);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    if (!collapsed) observer.observe(content!);
    return () => observer.disconnect();
  }, [collapsed, hasActions]);

  return { rowRef, slotRef, contentRef, collapsed: collapsed && hasActions };
};

/** On narrow rows the controls move behind one button, so the message keeps the row's full width. */
const CollapsedControls = ({ children }: { children: ReactNode }) => (
  <Popover.Root positioning={{ placement: "top-start" }} lazyMount unmountOnExit>
    <Tooltip content="Chat settings">
      <Popover.Trigger asChild>
        <IconButton size="xs" variant="ghost" aria-label="Chat settings">
          <Ellipsis size={14} />
        </IconButton>
      </Popover.Trigger>
    </Tooltip>
    <Portal>
      <Popover.Positioner>
        <Popover.Content width="auto" maxW="calc(100vw - 2rem)">
          <Stack p="2xs" gap="2xs" align="flex-start" aria-label="Chat settings">
            {children}
          </Stack>
        </Popover.Content>
      </Popover.Positioner>
    </Portal>
  </Popover.Root>
);

/** Attachments, model controls and sending share one row under the message. */
export const ChatInputActionRow = (props: ChatInputActionRowProps) => {
  const { buttonAction, submitLabel, submitTitle, messageTitle, runAction } = props;
  const { rowRef, slotRef, contentRef, collapsed } = useCollapsedControls(Boolean(props.actions));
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
    <Flex ref={rowRef} align="center" gap="2xs" minH={COMPOSER_CONTROL_HEIGHT} mt="xs">
      {props.attachmentActions}
      <Flex ref={slotRef} className="ps-chat-composer__controls" css={props.controlsCss}>
        {collapsed ? (
          <CollapsedControls>{props.actions}</CollapsedControls>
        ) : (
          <Flex ref={contentRef} align="center" gap="2xs" flexShrink={0}>
            {props.actions}
          </Flex>
        )}
      </Flex>
      <Flex flexShrink={0} align="center" gap="2xs" ms="auto">
        {props.submitActions}
        {submitButton}
      </Flex>
    </Flex>
  );
};
