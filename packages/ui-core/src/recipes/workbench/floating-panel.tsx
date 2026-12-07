/** @jsxImportSource @emotion/react */
import { bindDrag } from "@ui-sdk/core";
import { type ReactNode, type RefObject, useEffect, useRef } from "react";

import type { Alignment } from "./floating-placement";

interface Size {
  width: number;
  height: number;
}
interface Props {
  panelRef: RefObject<HTMLDivElement | null>;
  alignment: Alignment;
  preview?: { x: number; y: number };
  visible: boolean;
  label: string;
  width: number;
  minWidth: number;
  maxWidth?: number;
  resizable: boolean;
  origin?: { x: number; y: number };
  size?: Size;
  onResize: (next: Size | undefined) => void;
  onMove: (point: { x: number; y: number }) => void;
  children: ReactNode;
}

export const FloatingPanel = ({
  panelRef: panel,
  alignment,
  preview,
  visible,
  label,
  width,
  minWidth,
  maxWidth,
  resizable,
  origin,
  size,
  onResize,
  onMove,
  children,
}: Props) => {
  const corners = (["left", "right"] as const).filter((corner) => origin || alignment !== corner);
  const cleanup = useRef<() => void>(null);
  useEffect(() => () => cleanup.current?.(), []);
  const resizeFrom = (corner: "left" | "right") => {
    const node = panel.current;
    const parent = node?.offsetParent;
    if (!node || !(parent instanceof HTMLElement)) return;
    const { offsetWidth: w, offsetHeight: h, offsetLeft: left, offsetTop: top } = node;
    const centered = !origin && alignment === "center";
    const limit = corner === "left" ? left + w : parent.clientWidth - left;
    const direction = corner === "left" ? -1 : 1;
    return (dx: number, dy: number) => {
      const width = Math.min(
        centered ? parent.clientWidth - 16 : limit,
        maxWidth ?? Infinity,
        Math.max(minWidth, w + dx * direction * (centered ? 2 : 1)),
      );
      const height = Math.min(top + h, Math.max(128, h - dy));
      onResize({ width, height });
      if (origin) onMove({ x: corner === "left" ? left + w - width : left, y: top + h - height });
    };
  };
  const inlineSize = `min(${size?.width ?? width}px, calc(100% - 2 * var(--pstdio-space-md)))`;
  const blockSize = size ? `min(${size.height}px, 100%)` : "min(38rem, 76%)";
  const anchoredLeft = { left: "var(--pstdio-space-md)", center: `calc((100% - ${inlineSize}) / 2)`, right: undefined }[
    alignment
  ];
  const point = preview ?? origin;
  return (
    <div
      ref={panel}
      hidden={!visible}
      data-floating-panel={visible || undefined}
      data-alignment={alignment}
      data-movement={origin ? "free" : "snap"}
      css={frameStyle}
      style={{
        width: inlineSize,
        height: blockSize,
        left: point ? `clamp(0px, ${point.x}px, 100% - ${inlineSize})` : anchoredLeft,
        right: point || alignment !== "right" ? "auto" : undefined,
        top: point && `clamp(0px, ${point.y}px, 100% - ${blockSize})`,
      }}
    >
      {children}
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
                onMove: ({ x, y }) => resize(x - clientX, y - clientY),
                onEnd: (end, canceled) => {
                  if (canceled) {
                    onResize(size);
                    if (origin) onMove(origin);
                  } else resize(end.clientX - clientX, end.clientY - clientY);
                  cleanup.current = null;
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
const frameStyle = {
  position: "absolute",
  zIndex: 4,
  insetInlineEnd: "var(--pstdio-space-md)",
  insetBlockEnd: "var(--pstdio-space-md)",
  background: "var(--pstdio-editor-background)",
  borderRadius: "var(--ui-radius)",
  boxShadow: "var(--ui-shadow)",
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
