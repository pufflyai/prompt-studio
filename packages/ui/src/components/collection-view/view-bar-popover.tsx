import { type CSSProperties, createContext, type ReactNode, type RefObject, useContext } from "react";
import { ScopedPopover as Popover } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";

const ViewBarPopoverContext = createContext(false);
// Resolve the positioning engine's local size on the positioner so nested panes can inherit it.
const positionerStyle = { "--pstdio-view-bar-available-height": "var(--available-height)" } as CSSProperties;

export interface ViewBarPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The button the menu opens from. Several buttons can open the same menu. */
  anchorRef: RefObject<HTMLElement | null>;
  width: string;
  placement?: "bottom-start" | "bottom-end";
  /** The quick picker draws its own panes edge to edge. */
  padding?: "0" | "2xs";
  testId?: string;
  children: ReactNode;
}

/** The menu shell for Search, Filter, and Sort. Menus inside it render in place, so using them never closes it. */
export const ViewBarPopover = (props: ViewBarPopoverProps) => {
  const { open, onOpenChange, anchorRef, width, placement = "bottom-start", padding = "2xs", testId, children } = props;
  const nested = useContext(ViewBarPopoverContext);

  return (
    <Popover.Root
      open={open}
      lazyMount
      unmountOnExit
      positioning={{
        placement,
        strategy: "fixed",
        hideWhenDetached: true,
        offset: { mainAxis: 8 },
        getAnchorElement: () => anchorRef.current,
      }}
      onOpenChange={(details) => onOpenChange(details.open)}
      onInteractOutside={(event) => {
        const target = event.detail.originalEvent.target;
        if (target instanceof Node && anchorRef.current?.contains(target)) event.preventDefault();
      }}
    >
      <Portal disabled={nested}>
        <Popover.Positioner style={positionerStyle}>
          <Popover.Content
            data-testid={testId}
            width={width}
            maxWidth="calc(100vw - 32px)"
            padding={padding}
            gap="0"
            overflow="visible"
          >
            <ViewBarPopoverContext value>{children}</ViewBarPopoverContext>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};
