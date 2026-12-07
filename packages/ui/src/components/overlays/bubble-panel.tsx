import { Button } from "@ui-sdk/react/button";
import { Minus, SquareArrowOutUpRight } from "lucide-react";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { Header } from "@/components/layout/header";
import { PANEL_HEADER_CONTROL_SIZE } from "@/components/layout/panel-header.constants";
import { Tooltip } from "@/components/primitives/tooltip";
import { Portal } from "@/utils/ui-scope";
import "./bubble.css";

interface BubblePanelContainerProps extends HTMLAttributes<HTMLDivElement> {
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

  const { style, className, ...container } = containerProps ?? {};
  return (
    <Portal>
      <div
        ref={ref}
        role="dialog"
        data-testid={testId}
        aria-label={ariaLabel ?? title}
        {...container}
        className={className ? `pstdio-bubble-panel ${className}` : "pstdio-bubble-panel"}
        style={{ width, height, ...style }}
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
              <div style={{ flex: 1 }} />
              <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 1)" }}>
                {onPopOut ? (
                  <Tooltip content={popOutLabel}>
                    <Button
                      data-size={PANEL_HEADER_CONTROL_SIZE}
                      data-variant="ghost"
                      aria-label={popOutLabel}
                      onClick={onPopOut}
                    >
                      <SquareArrowOutUpRight size={16} />
                    </Button>
                  </Tooltip>
                ) : null}
                {onClose ? (
                  <Tooltip content={closeLabel}>
                    <Button
                      data-size={PANEL_HEADER_CONTROL_SIZE}
                      data-variant="ghost"
                      aria-label={closeLabel}
                      onClick={onClose}
                    >
                      <Minus size={16} />
                    </Button>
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
      </div>
    </Portal>
  );
});
