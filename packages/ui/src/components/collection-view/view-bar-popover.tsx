import { Popover, PopoverContent } from "@ui-sdk/react/popover";
import {
  type CSSProperties,
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useUiPortalContainer } from "@/utils/ui-scope";
import { useScopedOpen } from "@/utils/use-scoped-open";

const ViewBarPopoverContext = createContext<RefObject<HTMLDivElement | null> | null>(null);

export interface ViewBarPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The button the menu opens from. Several buttons can open the same menu. */
  anchorRef: RefObject<HTMLElement | null>;
  label: string;
  width: string;
  placement?: "bottom-start" | "bottom-end";
  /** The quick picker draws its own panes edge to edge. */
  padding?: "0" | "2xs";
  testId?: string;
  children: ReactNode;
}

/** Keeps nested pickers in the owning popover so working in one preserves the parent. */
export const ViewBarPopover = (props: ViewBarPopoverProps) => {
  const {
    open,
    onOpenChange,
    anchorRef,
    label,
    width,
    placement = "bottom-start",
    padding = "2xs",
    testId,
    children,
  } = props;
  const parent = useContext(ViewBarPopoverContext);
  const surface = useUiPortalContainer();
  const popup = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (open) setAnchor(anchorRef.current);
  }, [open, anchorRef]);
  const scoped = useScopedOpen({ open, onOpenChange: (details: { open: boolean }) => onOpenChange(details.open) });
  const style = {
    width,
    maxWidth: "calc(100vw - 32px)",
    padding: padding === "0" ? 0 : "var(--pstdio-space-2xs)",
    gap: 0,
    overflow: "visible",
    // The SDK's measured height is local to the popup. Its child panes need the same constraint.
    "--pstdio-view-bar-available-height": "var(--available-height)",
  } as CSSProperties;

  return (
    <Popover
      container={parent?.current ?? surface ?? globalThis.document?.body}
      open={scoped.open && anchor !== null}
      onOpenChange={(next, details) => {
        const target = details.event?.target;
        if (
          !next &&
          details.reason === "outside-press" &&
          target instanceof Node &&
          anchorRef.current?.contains(target)
        ) {
          details.cancel();
          return;
        }
        scoped.onOpenChange?.({ open: next });
      }}
    >
      <PopoverContent
        ref={popup}
        anchor={anchor}
        aria-label={label}
        data-testid={testId}
        align={placement === "bottom-end" ? "end" : "start"}
        sideOffset={8}
        collisionPadding={16}
        finalFocus={() => anchorRef.current}
        style={style}
      >
        <ViewBarPopoverContext value={popup}>{children}</ViewBarPopoverContext>
      </PopoverContent>
    </Popover>
  );
};
