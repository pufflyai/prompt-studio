import * as React from "react";
import type { ScopedTooltip as ChakraTooltip } from "@/utils/scoped-tooltip";

export interface TooltipProps extends React.ComponentProps<typeof ChakraTooltip.Root> {
  children?: React.ReactElement;
  portalled?: boolean;
  portalRef?: React.RefObject<HTMLElement>;
  content: React.ReactNode;
  contentProps?: React.ComponentProps<typeof ChakraTooltip.Content>;
  disabled?: boolean;
  /** Show the tooltip only while this label is clipped. */
  overflowRef?: React.RefObject<HTMLElement | null>;
}

export const tooltipOpenDelay = 380;

export const isTooltipLabelClipped = (label: HTMLElement) =>
  [label, ...label.querySelectorAll("*")].some(
    (element) =>
      element.textContent?.trim() &&
      element.getClientRects().length &&
      !element.closest('[aria-hidden="true"], [hidden]') &&
      (element.scrollWidth > element.clientWidth ||
        (element.clientHeight > 0 && element.scrollHeight > element.clientHeight)),
  );

export const useTooltipOverflow = (overflowRef?: React.RefObject<HTMLElement | null>) => {
  const [overflowing, setOverflowing] = React.useState(false);

  React.useLayoutEffect(() => {
    const label = overflowRef?.current;
    if (!label) return;
    const measure = () => setOverflowing(isTooltipLabelClipped(label));
    const observer = new ResizeObserver(measure);
    const observeLabels = () => {
      observer.disconnect();
      observer.observe(label);
      for (const child of label.querySelectorAll("*")) if (child.textContent?.trim()) observer.observe(child);
    };
    observeLabels();
    measure();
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

  return overflowing;
};

// Diagnostic only. Keep the actual controls and omit their popup and overflow controller.
export const Tooltip = React.forwardRef<HTMLDivElement, TooltipProps>(function Tooltip(props, _ref) {
  return props.children ?? null;
});
