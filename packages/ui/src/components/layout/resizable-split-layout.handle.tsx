import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import type { getResizableSplitAxis } from "@/components/layout/resizable-split-layout.geometry";

// Two separators share one behaviour. The "gap" separator sits between panel
// cards: it is as wide as the panel gap and shows a grip of three dots. The
// "line" separator divides content inside a panel: it is a 1px border line.
// Both become a full-length bar after a short hover delay, while dragging, or
// on keyboard focus, and both have an invisible hit area wider than themselves.

export type ResizableSplitSeparator = "gap" | "line";

const HOVER_DELAY_MS = 250;
const GRIP_DOTS = [0, 1, 2];

interface ResizeHandleProps {
  axis: ReturnType<typeof getResizableSplitAxis>;
  bounds: { minSize: number; maxSize: number };
  hidden: boolean;
  collapsible: boolean;
  contentPanelId: string;
  dragging: boolean;
  atClosedEdge: boolean;
  resizablePanelId: string;
  resizeLabel: string;
  resolvedPanelSize: number;
  separator: ResizableSplitSeparator;
  separatorRef: RefObject<HTMLDivElement | null>;
  onCollapse: () => void;
  onResizeKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onResizeStart: (event: ReactPointerEvent<HTMLDivElement>) => void;
}

export const ResizeHandle = (props: ResizeHandleProps) => {
  const {
    axis,
    bounds,
    hidden,
    collapsible,
    contentPanelId,
    dragging,
    atClosedEdge,
    resizablePanelId,
    resizeLabel,
    resolvedPanelSize,
    separator,
    separatorRef,
    onCollapse,
    onResizeKeyDown,
    onResizeStart,
  } = props;
  const line = separator === "line";
  const [hovered, setHovered] = useState(false);
  const hoverTimerRef = useRef(0);
  const active = hovered || dragging;

  useEffect(() => () => window.clearTimeout(hoverTimerRef.current), []);

  const handlePointerEnter = () => {
    hoverTimerRef.current = window.setTimeout(() => setHovered(true), HOVER_DELAY_MS);
  };

  const handlePointerLeave = () => {
    window.clearTimeout(hoverTimerRef.current);
    setHovered(false);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: The resize separator is interactive and contains the visible grip.
    <div
      className="pstdio-split-separator"
      ref={separatorRef}
      data-collapsed={hidden}
      data-closed-edge={atClosedEdge || undefined}
      data-active={active || undefined}
      data-separator={separator}
      inert={hidden}
      role="separator"
      aria-label={resizeLabel}
      aria-orientation={axis.separatorOrientation}
      aria-controls={`${resizablePanelId} ${contentPanelId}`}
      aria-valuemin={collapsible || resolvedPanelSize === 0 ? 0 : Math.round(bounds.minSize)}
      aria-valuemax={Math.round(bounds.maxSize)}
      aria-valuenow={Math.round(resolvedPanelSize)}
      aria-hidden={hidden || undefined}
      tabIndex={hidden ? -1 : 0}
      style={{ cursor: axis.cursor }}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onPointerDown={onResizeStart}
      onDoubleClick={collapsible ? onCollapse : undefined}
      onKeyDown={onResizeKeyDown}
    >
      {line ? null : (
        <span data-part="grip" aria-hidden>
          {GRIP_DOTS.map((dot) => (
            <i key={dot} />
          ))}
        </span>
      )}
      <span data-part="bar" aria-hidden />
    </div>
  );
};
