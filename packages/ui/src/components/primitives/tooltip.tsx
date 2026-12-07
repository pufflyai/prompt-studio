import { Tooltip as SdkTooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import * as React from "react";
import { TooltipPresence } from "@/utils/tooltip-presence";
import { useUiPortalContainer } from "@/utils/ui-scope";
import { useScopedOpen } from "@/utils/use-scoped-open";
import "./tooltip.css";

type TooltipSide = "top" | "right" | "bottom" | "left";
type TooltipAlign = "start" | "center" | "end";
export interface TooltipProps {
  children?: React.ReactElement;
  portalled?: boolean;
  portalRef?: React.RefObject<HTMLElement | null>;
  content: React.ReactNode;
  contentProps?: React.ComponentProps<typeof TooltipContent>;
  disabled?: boolean;
  interactive?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (details: { open: boolean }) => void;
  openDelay?: number;
  closeDelay?: number;
  ids?: { trigger?: string; content?: string };
  positioning?: {
    placement?: TooltipSide | `${TooltipSide}-${TooltipAlign}`;
    strategy?: "fixed" | "absolute";
    hideWhenDetached?: boolean;
  };
  /** Show the tooltip only while this label is clipped. */
  overflowRef?: React.RefObject<HTMLElement | null>;
}
export const tooltipOpenDelay = 380;

export const Tooltip = React.forwardRef<HTMLDivElement, TooltipProps>(function Tooltip(props, ref) {
  const {
    children,
    disabled,
    portalled = true,
    content,
    contentProps,
    portalRef,
    ids,
    overflowRef,
    positioning,
    interactive,
    openDelay = tooltipOpenDelay,
    closeDelay = 100,
  } = props;
  const container = useUiPortalContainer();
  const scoped = useScopedOpen({ open: props.open, defaultOpen: props.defaultOpen, onOpenChange: props.onOpenChange });

  const [overflowing, setOverflowing] = React.useState(false);

  React.useLayoutEffect(() => {
    const label = overflowRef?.current;
    if (!label) return;
    const clipped = (element: Element) =>
      Boolean(
        element.textContent?.trim() &&
          element.getClientRects().length &&
          !element.closest('[aria-hidden="true"], [hidden]') &&
          ((element.clientWidth > 0 && element.scrollWidth > element.clientWidth) ||
            (element.clientHeight > 0 && element.scrollHeight > element.clientHeight)),
      );
    const measure = () => setOverflowing([label, ...label.querySelectorAll("*")].some(clipped));
    const observer = new ResizeObserver(measure);
    const observeLabels = () => {
      observer.disconnect();
      observer.observe(label);
      for (const child of label.querySelectorAll("*")) if (child.textContent?.trim()) observer.observe(child);
    };
    observeLabels();
    const textObserver = new MutationObserver(() => {
      observeLabels();
      measure();
    });
    textObserver.observe(label, {
      childList: true,
      characterData: true,
      subtree: true,
      attributeFilter: ["aria-hidden", "hidden"],
    });
    return () => {
      observer.disconnect();
      textObserver.disconnect();
    };
  }, [overflowRef]);

  const isEmptyContent = (node: React.ReactNode): boolean => {
    if (node === null || node === undefined || node === false) return true;
    const arr = React.Children.toArray(node);
    if (arr.length === 0) return true;
    return arr.every((child) => (typeof child === "string" ? child.trim().length === 0 : false));
  };

  const unavailable = disabled || isEmptyContent(content);
  if (unavailable && !overflowRef) return children;
  // Keep overflow labels mounted so their observers and keyboard focus survive eligibility changes.
  const visibilityBlocked = Boolean(unavailable || (overflowRef && !overflowing));

  const [side, align] = (positioning?.placement ?? "top").split("-") as [TooltipSide, TooltipAlign?];
  return (
    <TooltipPresence value={true}>
      <SdkTooltip
        type="description"
        delay={openDelay}
        closeDelay={closeDelay}
        container={portalled ? (portalRef?.current ?? container) : undefined}
        disabled={visibilityBlocked}
        open={visibilityBlocked ? false : scoped.open}
        defaultOpen={scoped.defaultOpen}
        onOpenChange={(open) => scoped.onOpenChange?.({ open })}
      >
        <TooltipTrigger id={ids?.trigger} render={children} />
        {!visibilityBlocked && (
          <TooltipContent
            id={ids?.content}
            ref={ref}
            side={side}
            align={align}
            data-interactive={interactive || undefined}
            className="pstdio-tooltip"
            {...contentProps}
          >
            {content}
          </TooltipContent>
        )}
      </SdkTooltip>
    </TooltipPresence>
  );
});
