/** @jsxImportSource @emotion/react */
import { bindDrag } from "@ui-sdk/core";
import { Minus, SquareArrowOutUpRight } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";

import { IconButton } from "../../components/icon-button";
import type { DockPosition } from "./docking";
import type { Alignment } from "./floating-placement";

type HorizontalEdge = "left" | "right";
const attachGap = 24;
const squeezeDistance = 24;

interface Size {
  width: number;
  height: number;
}
interface Props {
  panelRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  alignment: Alignment;
  preview?: { x: number; y: number };
  visible: boolean;
  label: string;
  width: number;
  minWidth: number;
  maxWidth?: number;
  resizable: boolean;
  showHeader: boolean;
  movable: boolean;
  onAttach?: () => void;
  attachOnResize: { edges: readonly DockPosition[]; attach: (edge: HorizontalEdge) => void };
  onClose?: () => void;
  origin?: { x: number; y: number };
  size?: Size;
  onResize: (next: Size | undefined) => void;
  onMove: (point: { x: number; y: number }) => void;
}

export const FloatingPanel = ({
  panelRef: panel,
  contentRef,
  alignment,
  preview,
  visible,
  label,
  width,
  minWidth,
  maxWidth,
  resizable,
  showHeader,
  movable,
  onAttach,
  attachOnResize,
  onClose,
  origin,
  size,
  onResize,
  onMove,
}: Props) => {
  const corners = (["left", "right"] as const).filter((corner) => origin || alignment !== corner);
  const cleanup = useRef<() => void>(null);
  const [attachPreview, setAttachPreview] = useState<HorizontalEdge>();
  useEffect(() => () => cleanup.current?.(), []);
  const resizeFrom = (corner: HorizontalEdge) => {
    const node = panel.current;
    const parent = node?.offsetParent;
    if (!node || !(parent instanceof HTMLElement)) return;
    const { offsetWidth: w, offsetHeight: h, offsetLeft: left, offsetTop: top } = node;
    const centered = !origin && alignment === "center";
    const edge = corner === "left" ? "right" : "left";
    const gap = edge === "left" ? left : parent.clientWidth - (left + w);
    const canAttach = !centered && gap <= attachGap && attachOnResize.edges.includes(edge);
    const availableWidth = corner === "left" ? left + w : parent.clientWidth - left;
    const limit = Math.min(centered ? parent.clientWidth - 16 : availableWidth, maxWidth ?? Infinity);
    const minimumWidth = Math.min(minWidth, limit);
    const direction = corner === "left" ? -1 : 1;
    return (dx: number, dy: number) => {
      const requestedWidth = w + dx * direction * (centered ? 2 : 1);
      const width = Math.min(limit, Math.max(minimumWidth, requestedWidth));
      const height = Math.min(top + h, Math.max(128, h - dy));
      onResize({ width, height });
      if (origin) onMove({ x: corner === "left" ? left + w - width : left, y: top + h - height });
      if (canAttach && requestedWidth <= minimumWidth - squeezeDistance) return edge;
    };
  };
  const inlineSize = `min(${size?.width ?? width}px, calc(100% - 2 * var(--pstdio-space-md)))`;
  const blockSize = size ? `min(${size.height}px, 100%)` : "min(38rem, 76%)";
  const anchoredLeft = { left: "var(--pstdio-space-md)", center: `calc((100% - ${inlineSize}) / 2)`, right: undefined }[
    alignment
  ];
  const point = preview ?? origin;
  const actionCount = Number(Boolean(onAttach)) + Number(Boolean(onClose));
  return (
    <div
      ref={panel}
      hidden={!visible}
      data-floating-panel={visible || undefined}
      data-alignment={alignment}
      data-movement={origin ? "free" : "snap"}
      data-attach-edge={attachPreview}
      css={[frameStyle, { "--floating-panel-action-count": actionCount }]}
      style={{
        width: inlineSize,
        height: blockSize,
        left: point ? `clamp(0px, ${point.x}px, 100% - ${inlineSize})` : anchoredLeft,
        right: point || alignment !== "right" ? "auto" : undefined,
        top: point && `clamp(0px, ${point.y}px, 100% - ${blockSize})`,
      }}
    >
      {showHeader && (
        <fieldset
          data-floating-panel-header=""
          data-panel-handle=""
          data-movable={movable || undefined}
          aria-label={`${label} header`}
          aria-keyshortcuts={movable ? "Alt+Shift+ArrowLeft Alt+Shift+ArrowRight Shift+F10" : undefined}
          tabIndex={movable ? 0 : undefined}
          css={headerStyle}
        >
          {onAttach && (
            <IconButton
              aria-label={`Reattach ${label}`}
              className="pstdio-action-quiet"
              data-size="xs"
              onClick={onAttach}
            >
              <SquareArrowOutUpRight aria-hidden="true" />
            </IconButton>
          )}
          {onClose && (
            <IconButton aria-label={`Close ${label}`} className="pstdio-action-quiet" data-size="xs" onClick={onClose}>
              <Minus aria-hidden="true" />
            </IconButton>
          )}
        </fieldset>
      )}
      <div ref={contentRef} data-floating-panel-content="" css={{ flex: 1, minHeight: 0 }} />
      {resizable &&
        corners.map((corner) => (
          <button
            key={corner}
            type="button"
            aria-label={`Resize floating ${label} from top ${corner}`}
            title="Drag to resize, or use the arrow keys"
            css={handleStyle}
            data-resize-corner={corner}
            onPointerDown={(event) => {
              if (event.button !== 0 || !event.isPrimary) return;
              const resize = resizeFrom(corner);
              if (!resize) return;
              const { clientX, clientY } = event;
              cleanup.current?.();
              cleanup.current = bindDrag(event.currentTarget, event.nativeEvent, {
                cancelOnEscape: true,
                onMove: ({ x, y }) => setAttachPreview(resize(x - clientX, y - clientY)),
                onEnd: (end, canceled) => {
                  cleanup.current = null;
                  setAttachPreview(undefined);
                  if (canceled) {
                    onResize(size);
                    if (origin) onMove(origin);
                  } else {
                    const edge = resize(end.clientX - clientX, end.clientY - clientY);
                    if (edge) attachOnResize.attach(edge);
                  }
                },
              });
            }}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 32 : 8;
              const deltas: Record<string, [number, number]> = {
                ArrowLeft: [-step, 0],
                ArrowRight: [step, 0],
                ArrowUp: [0, -step],
                ArrowDown: [0, step],
              };
              const delta = deltas[event.key];
              if (!delta) return;
              event.preventDefault();
              resizeFrom(corner)?.(...delta);
            }}
          />
        ))}
    </div>
  );
};
const sideTabTray =
  '> [data-floating-panel-content] > div > [data-dock-region="side"] > [data-workbench-pane="side"] > [data-slot="tabs"] > [data-tab-tray]';
const actionInset = "max(var(--pstdio-space-lg), 16px)";
const frameStyle = {
  "--floating-panel-actions-width": `calc((var(--pstdio-control-height-xs) + var(--pstdio-space-2xs)) * var(--floating-panel-action-count) + ${actionInset})`,
  position: "absolute",
  "&:not([hidden])": { display: "flex", flexDirection: "column" },
  zIndex: 4,
  insetInlineEnd: "var(--pstdio-space-md)",
  insetBlockEnd: "var(--pstdio-space-md)",
  background: "var(--pstdio-editor-background)",
  borderRadius: "var(--ui-radius)",
  boxShadow: "var(--ui-shadow)",
  "&[data-attach-edge]": { outline: "var(--pstdio-focus-width) solid var(--pstdio-fg-info)" },
  // The tabs and the presentation controls share a header row when the dock contains a tab tray.
  [`&:has(${sideTabTray}) > [data-floating-panel-header]`]: {
    position: "absolute",
    zIndex: 1,
    insetBlockStart: "var(--pstdio-border-width)",
    insetInlineEnd: 0,
    inlineSize: "var(--floating-panel-actions-width)",
    paddingInlineStart: 0,
    borderBlockEnd: 0,
  },
  [`&:has(> [data-floating-panel-header]) ${sideTabTray}`]: {
    paddingInlineEnd: "var(--floating-panel-actions-width)",
  },
} as const;
const headerStyle = {
  display: "flex",
  justifyContent: "flex-end",
  alignItems: "center",
  gap: "var(--pstdio-space-2xs)",
  minInlineSize: 0,
  boxSizing: "border-box",
  margin: 0,
  paddingBlock: 0,
  paddingInline: actionInset,
  flex: "none",
  blockSize: "var(--pstdio-row-height)",
  border: 0,
  borderBlockEnd: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
  "&[data-movable]": { cursor: "grab", touchAction: "none" },
  "&[data-movable]:active": { cursor: "grabbing" },
} as const;
const handleStyle = {
  position: "absolute",
  zIndex: 2,
  top: 0,
  width: 16,
  height: 16,
  border: 0,
  padding: 0,
  background: "transparent",
  color: "var(--ui-muted-foreground)",
  touchAction: "none",
  "&::before": {
    content: '""',
    position: "absolute",
    top: 2,
    width: 8,
    height: 8,
    borderTop: "2px solid currentColor",
    opacity: 0,
    pointerEvents: "none",
  },
  "&[data-resize-corner=left]": {
    left: 0,
    cursor: "nwse-resize",
    "&::before": { left: 2, borderLeft: "2px solid", borderTopLeftRadius: 3 },
  },
  "&[data-resize-corner=right]": {
    right: 0,
    cursor: "nesw-resize",
    "&::before": { right: 2, borderRight: "2px solid", borderTopRightRadius: 3 },
  },
  "&:is(:hover, :focus-visible, :active)::before": { opacity: 1 },
} as const;
