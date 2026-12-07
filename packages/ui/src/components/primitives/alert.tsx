import { Box, ButtonPropsProvider, Alert as ChakraAlert, IconButton } from "@chakra-ui/react";
import { X } from "lucide-react";
import * as React from "react";
import { linkifyAlertContent } from "./alert-content";
import { CopyButton } from "./copy-button";
import { ScrollArea } from "./scroll-area";

export interface AlertProps extends Omit<ChakraAlert.RootProps, "title"> {
  startElement?: React.ReactNode;
  // Recovery controls in the bottom-right footer. Buttons inherit compact, themed ghost defaults.
  endElement?: React.ReactNode;
  title?: React.ReactNode;
  icon?: React.ReactElement;
  /** Conversation records can disable dismissal while retaining copy and recovery controls. */
  dismissible?: boolean;
  // Shows a close button that dismisses the alert.
  onClose?: () => void;
  closeLabel?: string;
  /** Compact feedback beside an action or field. */
  compact?: boolean;
}

const alertText = (content: React.ReactNode): string => {
  let text = "";
  React.Children.forEach(content, (child) => {
    if (React.isValidElement<{ children?: React.ReactNode }>(child)) text += alertText(child.props.children);
    else if (typeof child === "string" || typeof child === "number" || typeof child === "bigint") text += String(child);
  });
  return text;
};

const AlertCloseButton = (props: { onClose?: () => void; label: string }) => {
  const { onClose, label } = props;
  return onClose ? (
    <IconButton aria-label={label} position="absolute" top="0" insetInlineEnd="0" onClick={onClose}>
      <X />
    </IconButton>
  ) : null;
};

export const AlertMessage = React.forwardRef<HTMLDivElement, AlertProps>(function Alert(props, ref) {
  const {
    title,
    children,
    icon,
    startElement,
    endElement,
    onClose,
    closeLabel = "Dismiss",
    dismissible = true,
    compact,
    ...rest
  } = props;
  const contentRef = React.useRef<HTMLDivElement>(null);
  const isError = rest.status === "error";
  const defaultDismissal = dismissible && isError && !onClose;
  const heading = defaultDismissal ? alertText(title) : "";
  const message = defaultDismissal ? alertText(children) : "";
  const [dismissed, setDismissed] = React.useState<{ heading: string; message: string }>();
  const sameError = defaultDismissal && dismissed?.heading === heading && dismissed.message === message;
  if (dismissed && !sameError) setDismissed(undefined);
  if (sameError) return null;
  const dismiss = defaultDismissal ? () => setDismissed({ heading, message }) : undefined;
  const close = dismissible ? (onClose ?? dismiss) : undefined;
  const copyable = isError && !compact;
  return (
    <ChakraAlert.Root ref={ref} size={compact ? "sm" : undefined} role={isError ? "alert" : undefined} {...rest}>
      {startElement || <ChakraAlert.Indicator>{icon}</ChakraAlert.Indicator>}
      <ButtonPropsProvider value={{ variant: "ghost", size: "2xs" }}>
        <ChakraAlert.Content>
          <div style={{ position: "relative", minWidth: 0, minHeight: 0, flex: "1" }}>
            <ScrollArea contentRef={contentRef}>
              <Box paddingEnd={close ? "xl" : undefined}>
                <ChakraAlert.Title>{linkifyAlertContent(title)}</ChakraAlert.Title>
                {children ? <ChakraAlert.Description>{linkifyAlertContent(children)}</ChakraAlert.Description> : null}
              </Box>
            </ScrollArea>
            <AlertCloseButton onClose={close} label={closeLabel} />
          </div>
          {endElement || copyable ? (
            <div
              className="pstdio-row"
              style={{
                gap: "var(--pstdio-space-xs)",
                paddingTop: "var(--pstdio-space-md)",
                justifyContent: "flex-end",
                alignItems: "flex-end",
                flexWrap: "wrap",
                minWidth: 0,
                flexShrink: "0",
              }}
            >
              {copyable ? (
                <CopyButton size="2xs" label="Copy error message" text={() => contentRef.current?.innerText ?? ""} />
              ) : null}
              {endElement}
            </div>
          ) : null}
        </ChakraAlert.Content>
      </ButtonPropsProvider>
    </ChakraAlert.Root>
  );
});
