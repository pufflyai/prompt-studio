import { chakra, type HTMLChakraProps, IconButton, Spacer, useRecipe } from "@chakra-ui/react";
import { Minus, SquareArrowOutUpRight } from "lucide-react";
import { forwardRef, type ReactNode } from "react";
import { Header } from "@/components/layout/header";
import { PANEL_HEADER_CONTROL_SIZE } from "@/components/layout/panel-header.constants";
import { Tooltip } from "@/components/primitives/tooltip";
import { Portal } from "@/utils/ui-scope";

interface BubblePanelContainerProps extends HTMLChakraProps<"section"> {
  [attribute: `data-${string}`]: string | number | boolean | undefined;
}

export interface BubblePanelProps {
  isOpen?: boolean;
  title?: string;
  menu?: ReactNode;
  /** Replace the complete header, including its controls. */
  header?: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  onPopOut?: (() => void) | null;
  popOutLabel?: string;
  width?: string;
  height?: string;
  containerProps?: BubblePanelContainerProps;
  testId?: string;
  "aria-label"?: string;
  children?: ReactNode;
  overlay?: ReactNode;
}

export const BubblePanel = forwardRef<HTMLDivElement, BubblePanelProps>(function BubblePanel(props, ref) {
  const {
    isOpen = false,
    title,
    menu,
    header,
    onClose,
    closeLabel,
    onPopOut,
    popOutLabel,
    width = "28rem",
    height = "38rem",
    containerProps,
    testId,
    "aria-label": ariaLabel,
    children,
    overlay,
  } = props;

  const motion = useRecipe({ key: "bubblePanel" });

  return (
    <Portal>
      <chakra.section
        ref={ref}
        role="dialog"
        data-testid={testId}
        aria-label={ariaLabel ?? title}
        position="fixed"
        bottom="3"
        right="3"
        w={width}
        maxW="calc(100vw - 2rem)"
        h={height}
        maxH="calc(100vh - 2rem)"
        borderRadius="xs"
        borderWidth="1px"
        borderColor="border.subtle"
        bg="bg"
        overflow="hidden"
        zIndex="dropdown"
        {...containerProps}
        css={motion()}
        data-open={isOpen}
        inert={!isOpen}
        aria-hidden={!isOpen}
      >
        <div className="pstdio-flex" style={{ flexDirection: "column", height: "100%" }}>
          {header !== undefined ? (
            header
          ) : (
            <Header variant="main" gap="sm" flexShrink={0}>
              <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 1)", minWidth: 0 }}>
                {menu}
              </div>
              <Spacer />
              <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 1)" }}>
                {onPopOut ? (
                  <Tooltip content={popOutLabel}>
                    <IconButton
                      size={PANEL_HEADER_CONTROL_SIZE}
                      variant="ghost"
                      aria-label={popOutLabel}
                      onClick={onPopOut}
                    >
                      <SquareArrowOutUpRight size={16} />
                    </IconButton>
                  </Tooltip>
                ) : null}
                {onClose ? (
                  <Tooltip content={closeLabel}>
                    <IconButton
                      size={PANEL_HEADER_CONTROL_SIZE}
                      variant="ghost"
                      aria-label={closeLabel}
                      onClick={onClose}
                    >
                      <Minus size={16} />
                    </IconButton>
                  </Tooltip>
                ) : null}
              </div>
            </Header>
          )}
          <div
            style={{ flex: "1", minHeight: 0, display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}
          >
            {children}
          </div>
        </div>
        {overlay}
      </chakra.section>
    </Portal>
  );
});
