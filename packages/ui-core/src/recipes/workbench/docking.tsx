/** @jsxImportSource @emotion/react */
import { bindDrag } from "@ui-sdk/core";
import { GripHorizontal, PictureInPicture2 } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { RegionSettingsContext, type WorkbenchMode } from "./mode";

export type DockPosition = "left" | "right" | "top" | "bottom" | "floating";
export type WorkbenchRegionId = "main" | "navigation" | "side" | "bottom" | "activity";
type Move = { id: WorkbenchRegionId; target?: DockPosition };
type DockPoint = { x: number; y: number };
const arrows: Record<string, DockPosition> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "top",
  ArrowDown: "bottom",
  f: "floating",
};
const targetAt = (root: HTMLElement, x: number, y: number, startX: number, startY: number) => {
  const bounds = root.getBoundingClientRect();
  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
  let distance = Math.hypot(x - startX, y - startY);
  let nearest: DockPosition | undefined;
  for (const target of root.querySelectorAll<HTMLElement>("[data-dock-target]")) {
    const rect = target.getBoundingClientRect();
    const delta = Math.hypot(Math.max(rect.left - x, 0, x - rect.right), Math.max(rect.top - y, 0, y - rect.bottom));
    if (target.dataset.dockTarget === "floating" && delta > 0) continue;
    if (delta < distance) {
      nearest = target.dataset.dockTarget as DockPosition;
      distance = delta;
    }
  }
  return nearest;
};

export const panelDragHandle = (target: Element) => {
  const grip = target.closest<HTMLElement>("[data-move-panel]");
  if (grip) return grip;
  if (target.closest("button, a, input, select, textarea, [role=tab], [role=button], [contenteditable=true]"))
    return null;
  return target.closest<HTMLElement>("[data-panel-handle], [data-tab-tray]");
};

export const usePanelDocking = (
  destinations: (id: WorkbenchRegionId) => readonly DockPosition[],
  commit: (id: WorkbenchRegionId, position: DockPosition, point?: DockPoint) => void,
  mode?: WorkbenchMode,
) => {
  const root = useRef<HTMLElement>(null);
  const cleanup = useRef<() => void>(null);
  const [bounds, setBounds] = useState<{ left: number; top: number; width: number; height: number }>();
  const begin = (id: WorkbenchRegionId) => {
    const host = root.current;
    const frame = host?.querySelector(`[data-dock-boundary="${id === "main" ? "bottom" : id}"]`);
    if (!host || !frame) return;
    const box = frame.getBoundingClientRect();
    const area = host.getBoundingClientRect();
    setBounds({ left: box.left - area.left, top: box.top - area.top, width: box.width, height: box.height });
    setMove({ id });
  };
  const [move, setMove] = useState<Move>();
  const [announcement, announce] = useState("");
  useEffect(() => () => cleanup.current?.(), []);
  const finish = (id: WorkbenchRegionId, position: DockPosition, point?: DockPoint) => {
    if (destinations(id).includes(position)) {
      commit(id, position, point);
      announce(`${id} panel moved to ${position}.`);
    }
    setMove(undefined);
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLButtonElement>(`[data-move-panel="${id}"]`)?.focus({ preventScroll: true }),
    );
  };
  const pointer = (event: PointerEvent<HTMLElement>) => {
    const node = root.current;
    const target = event.target;
    if (!node || !(target instanceof Element) || !event.isPrimary || event.button !== 0) return;
    if (target.closest("[data-core-workbench]") !== node) return;
    if (!panelDragHandle(target)) return;
    const region = target.closest<HTMLElement>("[data-dock-region]");
    const id = region?.dataset.dockRegion as WorkbenchRegionId | undefined;
    if (!id || !region || !destinations(id).length) return;
    event.preventDefault();
    const bounds = region.getBoundingClientRect();
    const offset = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    const point = (x: number, y: number) => {
      const area = node.getBoundingClientRect();
      return { x: x - area.left - offset.x, y: y - area.top - offset.y };
    };
    cleanup.current?.();
    cleanup.current = bindDrag(region, event.nativeEvent, {
      threshold: 5,
      cancelOnEscape: true,
      onStart: () => begin(id),
      onMove: ({ x, y }) => setMove({ id, target: targetAt(node, x, y, event.clientX, event.clientY) }),
      onEnd: (end, canceled) => {
        cleanup.current = null;
        const to = !canceled && targetAt(node, end.clientX, end.clientY, event.clientX, event.clientY);
        if (to) finish(id, to, point(end.clientX, end.clientY));
        else setMove(undefined);
      },
    });
  };
  const keyboard = (id: WorkbenchRegionId, event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape") {
      setMove(undefined);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (move?.id === id && move.target) finish(id, move.target);
      else begin(id);
      return;
    }
    const position = arrows[event.key];
    if (move?.id !== id || !destinations(id).includes(position)) return;
    event.preventDefault();
    announce(`${position}. Press Enter to place the panel.`);
    setMove({ id, target: position });
  };
  const wrap = (id: WorkbenchRegionId, label: string, content: ReactNode) => (
    <div data-dock-region={id} data-accepts-tabs={mode?.regionSettings?.[id]?.acceptsTabs} css={regionStyle}>
      <RegionSettingsContext.Provider value={mode?.regionSettings?.[id] ?? {}}>
        {content}
      </RegionSettingsContext.Provider>
      {destinations(id).length > 0 && (
        <button
          type="button"
          data-move-panel={id}
          aria-label={`Move ${label}`}
          aria-pressed={move?.id === id}
          title={`Move ${label}. Drag, or press Space, an arrow key or F to float, then Enter.`}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            begin(id);
          }}
          onKeyDown={(event) => keyboard(id, event)}
        >
          <GripHorizontal aria-hidden="true" size={14} />
        </button>
      )}
    </div>
  );
  return {
    root,
    pointer,
    wrap,
    overlay: (
      <>
        {move && (
          <div data-panel-drag-overlay css={{ position: "absolute", inset: 0, zIndex: 10, cursor: "grabbing" }}>
            <div css={overlayStyle} style={bounds}>
              {destinations(move.id).map((position) => (
                <button
                  key={position}
                  type="button"
                  data-dock-target={position}
                  data-active={move.target === position || undefined}
                  aria-label={`Move ${move.id} panel to ${position}`}
                  onClick={() => finish(move.id, position)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setMove(undefined);
                  }}
                >
                  {position === "floating" && <PictureInPicture2 size={16} aria-hidden="true" />}
                </button>
              ))}
            </div>
          </div>
        )}
        <span role="status" data-slot="visually-hidden">
          {announcement}
        </span>
      </>
    ),
  };
};

const regionStyle = {
  position: "relative",
  blockSize: "100%",
  minBlockSize: 0,
  minInlineSize: 0,
  "& > [data-move-panel]": {
    position: "absolute",
    insetBlockStart: 0,
    insetInlineStart: "50%",
    transform: "translateX(-50%)",
    zIndex: 3,
    display: "grid",
    placeItems: "center",
    opacity: 0,
    border: 0,
    padding: "0 var(--pstdio-space-xs)",
    borderRadius: "var(--ui-radius)",
    background: "var(--pstdio-surface-subtle)",
    color: "var(--ui-muted-foreground)",
    cursor: "grab",
    touchAction: "none",
    "&::before": { content: '""', position: "absolute", inset: "-3px -6px 0" },
  },
  "& > [data-move-panel]:is(:hover, :focus-visible, :active)": { opacity: 1 },
  "& :is([data-panel-handle], [data-tab-tray])": { touchAction: "none" },
} as const;
const overlayStyle = {
  position: "absolute",
  "& > button": {
    position: "absolute",
    border: 0,
    margin: 0,
    padding: 0,
    background: "transparent",
    cursor: "grabbing",
    color: "var(--ui-muted-foreground)",
    "&::after": {
      content: '""',
      position: "absolute",
      top: "50%",
      left: "50%",
      transform: "translate(-50%, -50%)",
      width: 48,
      height: 6,
      borderRadius: 999,
      background: "color-mix(in srgb, var(--pstdio-drop-muted) 40%, transparent)",
      pointerEvents: "none",
    },
    "&:is([data-active], :focus-visible)::after": { background: "var(--pstdio-drop)" },
  },
  "& :is([data-dock-target=left], [data-dock-target=right])": {
    width: 12,
    insetBlock: 0,
    "&::after": { width: 6, height: 48 },
  },
  "& :is([data-dock-target=top], [data-dock-target=bottom])": { height: 12, insetInline: 0 },
  "& [data-dock-target=left]": { left: 0 },
  "& [data-dock-target=right]": { right: 0 },
  "& [data-dock-target=top]": { top: 0 },
  "& [data-dock-target=bottom]": { bottom: 0 },
  "& [data-dock-target=floating]": {
    left: "50%",
    top: "50%",
    transform: "translate(-50%, -50%)",
    display: "grid",
    placeItems: "center",
    width: 32,
    height: 32,
    borderRadius: "var(--ui-radius)",
    background: "var(--pstdio-surface-subtle)",
    "&::after": { display: "none" },
    "&[data-active]": { color: "var(--pstdio-drop)", outline: "1px solid currentColor" },
  },
} as const;
