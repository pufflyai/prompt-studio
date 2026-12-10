import { Box, Flex, type SystemStyleObject } from "@chakra-ui/react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import type { getResizableSplitAxis } from "@/components/layout/resizable-split-layout.geometry";
import { Tooltip } from "@/components/primitives/tooltip";

// Two separators share one behaviour. The "gap" separator sits between panel
// cards: it is as wide as the panel gap and shows a grip of three dots. The
// "line" separator divides content inside a panel: it is a 1px border line.
// Both become a full-length bar after a short hover delay, while dragging, or
// on keyboard focus, and both have an invisible hit area wider than themselves.

export type ResizableSplitSeparator = "gap" | "line";

const HOVER_DELAY_MS = 250;
const GRIP_DOTS = [0, 1, 2];
// Matches the closed separator thickness in the resizable split layout recipe.
const CLOSED_EDGE_STRIP_PX = 4;
const inwardDirection = {
  width: { 1: "right", "-1": "left" },
  height: { 1: "down", "-1": "up" },
} as const;

const resolveHandleLayout = (vertical: boolean) => {
  if (vertical) {
    return {
      hitArea: { top: 0, bottom: 0, insetInlineStart: "-1", insetInlineEnd: "-1" },
      gripDirection: "column" as const,
      bar: { top: "0", bottom: "0", insetInlineStart: "50%", w: "0.5", transform: "translateX(-50%)" },
    };
  }

  return {
    hitArea: { insetInline: 0, top: "-1", bottom: "-1" },
    gripDirection: "row" as const,
    bar: { top: "50%", insetInline: "0", h: "0.5", transform: "translateY(-50%)" },
  };
};

type HandleLayout = ReturnType<typeof resolveHandleLayout>;

interface HandlePartProps {
  active: boolean;
  layout: HandleLayout;
}

const ResizeHandleGrip = (props: HandlePartProps) => {
  const { active, layout } = props;

  return (
    <Flex
      data-part="grip"
      direction={layout.gripDirection}
      gap="3xs"
      opacity={active ? 0 : 1}
      transition="opacity 120ms ease"
    >
      {GRIP_DOTS.map((dot) => (
        <Box key={dot} boxSize="0.5" borderRadius="full" bg="border" />
      ))}
    </Flex>
  );
};

const ResizeHandleBar = (props: HandlePartProps) => {
  const { active, layout } = props;

  return (
    <Box
      data-part="bar"
      position="absolute"
      borderRadius="xs"
      bg="fg.info"
      opacity={active ? 1 : 0}
      transition="opacity 120ms ease"
      pointerEvents="none"
      {...layout.bar}
    />
  );
};

interface ResizeHandleProps {
  css: SystemStyleObject;
  axis: ReturnType<typeof getResizableSplitAxis>;
  bounds: { minSize: number; maxSize: number };
  hidden: boolean;
  spaceConstrained: boolean;
  collapsible: boolean;
  contentPanelId: string;
  dragging: boolean;
  opening: boolean;
  atClosedEdge: boolean;
  closedEdgeDepth: number;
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
    css,
    axis,
    bounds,
    hidden,
    spaceConstrained,
    collapsible,
    contentPanelId,
    dragging,
    opening,
    atClosedEdge,
    closedEdgeDepth,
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
  const layout = resolveHandleLayout(axis.separatorOrientation === "vertical");
  const [hovered, setHovered] = useState(false);
  const hoverTimerRef = useRef(0);
  const active = hovered || dragging;
  const openHint = `Drag ${inwardDirection[axis.dimension][axis.deltaDirection]} to open`;
  const visibility = hidden ? { "aria-hidden": true, tabIndex: -1 } : { tabIndex: 0 };
  // A closed divider overlays the content edge instead of reserving space beside it.
  // Dividers of enclosing splits closed on the same edge sit outside this one.
  // Once a drag starts opening the panel it rejoins the layout as the gap beside it.
  const closedStrip = atClosedEdge && !opening;
  const closedEdgeStyle = closedStrip
    ? ({
        position: "absolute",
        ...(axis.dimension === "width" ? { top: 0, bottom: 0 } : { left: 0, right: 0 }),
        [axis.side]: closedEdgeDepth * CLOSED_EDGE_STRIP_PX,
      } as const)
    : undefined;

  useEffect(() => () => window.clearTimeout(hoverTimerRef.current), []);

  const handlePointerEnter = () => {
    hoverTimerRef.current = window.setTimeout(() => setHovered(true), HOVER_DELAY_MS);
  };

  const handlePointerLeave = () => {
    window.clearTimeout(hoverTimerRef.current);
    setHovered(false);
  };

  const handle = (
    <Box
      css={css}
      ref={separatorRef}
      data-collapsed={hidden && !spaceConstrained}
      data-closed-edge={closedStrip || undefined}
      inert={hidden}
      // Measure the closed grip even when it cannot fit, without reserving space in the split.
      style={spaceConstrained ? { position: "absolute", visibility: "hidden", pointerEvents: "none" } : closedEdgeStyle}
      role="separator"
      aria-label={resizeLabel}
      aria-description={atClosedEdge ? openHint : undefined}
      aria-orientation={axis.separatorOrientation}
      aria-controls={`${resizablePanelId} ${contentPanelId}`}
      aria-valuemin={collapsible || resolvedPanelSize === 0 ? 0 : Math.round(bounds.minSize)}
      aria-valuemax={Math.round(bounds.maxSize)}
      aria-valuenow={Math.round(resolvedPanelSize)}
      {...visibility}
      position="relative"
      zIndex="docked"
      alignItems="center"
      justifyContent="center"
      flexShrink={0}
      bg={line ? "border.subtle" : undefined}
      cursor={axis.cursor}
      touchAction="none"
      outline="none"
      _before={atClosedEdge ? undefined : { content: '""', position: "absolute", ...layout.hitArea }}
      _focusVisible={{ "& [data-part=bar]": { opacity: 1 }, "& [data-part=grip]": { opacity: 0 } }}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onPointerDown={onResizeStart}
      onDoubleClick={collapsible ? onCollapse : undefined}
      onKeyDown={onResizeKeyDown}
    >
      {line || closedStrip ? null : <ResizeHandleGrip active={active} layout={layout} />}
      <ResizeHandleBar active={active} layout={layout} />
    </Box>
  );
  return (
    <Tooltip
      content={`${resizeLabel}. ${openHint}.`}
      open={atClosedEdge ? undefined : false}
      portalled={atClosedEdge && typeof document !== "undefined"}
    >
      {handle}
    </Tooltip>
  );
};
