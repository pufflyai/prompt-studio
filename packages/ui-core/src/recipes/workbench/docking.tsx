/** @jsxImportSource @emotion/react */
import { bindDrag } from "@ui-sdk/core";
import { GripHorizontal } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { RegionSettingsContext, type WorkbenchMode } from "./mode";

export type DockPosition = "left" | "right" | "top" | "bottom" | "floating";
export type WorkbenchRegionId = "main" | "navigation" | "side" | "bottom" | "activity";
type DockPoint = { x: number; y: number };
type Move = { id: WorkbenchRegionId; target?: DockPosition; point?: DockPoint; pointer?: boolean };
const panelHandles = "[data-panel-handle], [data-tab-tray]";
const controls =
  "button, a, input, select, textarea, iframe, [role=tab], [role=button], [role=treeitem], [role=slider], [role^=menuitem], [contenteditable=true]";
const arrows: Record<string, DockPosition> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "top",
  ArrowDown: "bottom",
  f: "floating",
};

export const panelDragHandle = (target: Element) => {
  const grip = target.closest<HTMLElement>("[data-move-panel]");
  if (grip) return grip;
  if (target.closest(controls)) return null;
  return target.closest<HTMLElement>(panelHandles);
};

interface DockingOptions {
  destinations: (id: WorkbenchRegionId) => readonly DockPosition[];
  currentPosition: (id: Exclude<WorkbenchRegionId, "main">) => DockPosition;
  physicalEdge: (id: WorkbenchRegionId, edge: DockPosition) => DockPosition;
  commit: (id: WorkbenchRegionId, position: DockPosition, point?: DockPoint) => void;
  mode?: WorkbenchMode;
}

const inside = (bounds: DOMRect, { x, y }: DockPoint) =>
  x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;

const edgeDistances = (frame: DOMRect, { x, y }: DockPoint) => ({
  left: Math.abs(x - frame.left),
  right: Math.abs(frame.right - x),
  top: Math.abs(y - frame.top),
  bottom: Math.abs(frame.bottom - y),
  floating: Infinity,
});

const pointerTarget = (
  frame: DOMRect,
  pointer: DockPoint,
  current: DockPosition,
  allowed: readonly DockPosition[],
  physicalEdge: (edge: DockPosition) => DockPosition,
) => {
  const { x, y } = pointer;
  const centered =
    Math.abs(x - (frame.left + frame.width / 2)) < frame.width / 8 &&
    Math.abs(y - (frame.top + frame.height / 2)) < frame.height / 8;
  if (centered && allowed.includes("floating")) return "floating";
  const distances = edgeDistances(frame, pointer);
  const closest = allowed.reduce(
    (edge, candidate) => (distances[physicalEdge(candidate)] < distances[physicalEdge(edge)] ? candidate : edge),
    current,
  );
  if (closest !== current) return closest;
};

const mainPointerTarget = (
  frame: DOMRect,
  point: DockPoint,
  origin: DockPoint,
  allowed: readonly DockPosition[],
  physicalEdge: (edge: DockPosition) => DockPosition,
) => {
  const distances = edgeDistances(frame, point);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  const horizontal = dx >= 0 ? (["right", "left"] as const) : (["left", "right"] as const);
  const vertical = dy >= 0 ? (["bottom", "top"] as const) : (["top", "bottom"] as const);
  const axes = Math.abs(dx) >= Math.abs(dy) ? [horizontal, vertical] : [vertical, horizontal];
  for (const [toward, away] of axes) {
    const target = allowed.find((edge) => physicalEdge(edge) === toward);
    if (target && distances[toward] < distances[away]) return target;
  }
};

export const usePanelDocking = (options: DockingOptions) => {
  const { destinations, currentPosition, physicalEdge, mode } = options;
  const root = useRef<HTMLElement>(null);
  const latest = useRef(options);
  const cleanup = useRef<() => void>(null);
  const [move, setMove] = useState<Move>();
  const [announcement, announce] = useState("");
  useLayoutEffect(() => {
    latest.current = options;
  });
  useEffect(() => () => cleanup.current?.(), []);

  const focusGrip = (id: WorkbenchRegionId) =>
    requestAnimationFrame(() => {
      root.current?.querySelector<HTMLButtonElement>(`[data-move-panel="${id}"]`)?.focus({ preventScroll: true });
    });
  const finish = (id: WorkbenchRegionId, target?: DockPosition, point?: DockPoint) => {
    if (target && latest.current.destinations(id).includes(target)) {
      latest.current.commit(id, target, point);
      announce(`${id} panel moved to ${target}.`);
    }
    setMove(undefined);
    focusGrip(id);
  };
  const begin = (id: WorkbenchRegionId) => {
    setMove({ id });
    announce("Use the arrow keys to preview a position, then press Enter to place the panel.");
  };
  const keyboardTarget = (id: WorkbenchRegionId, position: DockPosition) => {
    const allowed = destinations(id);
    if (allowed.includes(position)) return position;
    if (id !== "main" && position === currentPosition(id)) return position;
    return allowed.find((edge) => physicalEdge(id, edge) === position);
  };
  const pointer = (event: PointerEvent<HTMLElement>) => {
    const node = root.current;
    const target = event.target;
    if (!node || !(target instanceof Element) || !event.isPrimary || event.button !== 0) return;
    if (target.closest("[data-core-workbench]") !== node || !panelDragHandle(target)) return;
    const region = target.closest<HTMLElement>("[data-dock-region]");
    const id = region?.dataset.dockRegion as WorkbenchRegionId | undefined;
    if (!id || !region || !destinations(id).length) return;
    const workspace = node.querySelector<HTMLElement>(":scope > [data-workbench-dock-layout]");
    const layout =
      id === "main"
        ? workspace
        : [...node.querySelectorAll<HTMLElement>(`[data-dock-boundary="${id}"]`)].find(
            (candidate) => candidate.closest("[data-core-workbench]") === node,
          );
    if (!layout) return;

    event.preventDefault();
    // Hit testing stays anchored to the layout before the gesture.
    const frame = layout.getBoundingClientRect();
    const area = node.getBoundingClientRect();
    const bounds = region.getBoundingClientRect();
    const origin = { x: event.clientX, y: event.clientY };
    const offset = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    const position = id === "main" ? undefined : currentPosition(id);
    const edgeOnScreen = (edge: DockPosition) => physicalEdge(id, edge);
    const resolve = (point: DockPoint) => {
      if (!inside(area, point)) return;
      const allowed = destinations(id);
      return position
        ? pointerTarget(frame, point, position, allowed, edgeOnScreen)
        : mainPointerTarget(frame, point, origin, allowed, edgeOnScreen);
    };
    const floatAt = ({ x, y }: DockPoint) => {
      const body = workspace?.getBoundingClientRect() ?? area;
      return { x: x - body.left - offset.x, y: y - body.top - offset.y };
    };

    let started = false;
    cleanup.current?.();
    // The Workbench keeps capture while the live panel switches slots.
    cleanup.current = bindDrag(node, event.nativeEvent, {
      threshold: 6,
      cancelOnEscape: true,
      onStart: () => {
        started = true;
        // Header chrome can start a drag before the canvas frame has keyboard focus.
        if (!node.contains(node.ownerDocument.activeElement)) focusGrip(id);
      },
      onMove: ({ x, y }) => {
        const target = resolve({ x, y });
        const point = target === "floating" ? floatAt({ x, y }) : undefined;
        setMove((active) =>
          active?.pointer && active.id === id && active.target === target && !point
            ? active
            : { id, target, point, pointer: true },
        );
      },
      onEnd: (end, canceled) => {
        cleanup.current = null;
        if (!started) return;
        const to = { x: end.clientX, y: end.clientY };
        const target = canceled ? undefined : resolve(to);
        finish(id, target, target === "floating" ? floatAt(to) : undefined);
      },
    });
  };

  const keyboard = (id: WorkbenchRegionId, event: KeyboardEvent<HTMLButtonElement>) => {
    const active = move?.id === id && !move.pointer;
    if (event.key === "Tab" && active) {
      setMove(undefined);
      return;
    }
    if (event.key === "Escape" && active) {
      event.preventDefault();
      event.stopPropagation();
      finish(id);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (active && move.target) finish(id, move.target);
      else begin(id);
      return;
    }
    if (!active || event.altKey || event.shiftKey) return;
    const target = keyboardTarget(id, arrows[event.key]);
    if (target) {
      event.preventDefault();
      setMove({ id, target });
      announce(`${physicalEdge(id, target)}. Press Enter to place the panel.`);
      focusGrip(id);
    }
  };

  const wrap = (id: WorkbenchRegionId, label: string, content: ReactNode) => {
    const moving = move?.id === id;
    const movable = destinations(id).length > 0;
    return (
      <div
        data-dock-region={id}
        data-accepts-tabs={mode?.regionSettings?.[id]?.acceptsTabs}
        data-panel-draggable={movable || undefined}
        css={regionStyle}
      >
        <RegionSettingsContext.Provider value={mode?.regionSettings?.[id] ?? {}}>
          {content}
        </RegionSettingsContext.Provider>
        {(movable || moving) && (
          <button
            type="button"
            data-move-panel={id}
            aria-label={`Move ${label}`}
            aria-pressed={moving}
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
  };

  return {
    root,
    pointer,
    wrap,
    move,
    status: (
      <span role="status" data-slot="visually-hidden">
        {announcement}
      </span>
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
  "& > [data-move-panel]:is(:hover, :focus-visible, :active, [aria-pressed=true])": { opacity: 1 },
  [`&[data-panel-draggable] :is(${panelHandles})`]: {
    cursor: "grab",
    touchAction: "none",
    [`&:has(:is(${controls}):hover)`]: { cursor: "auto" },
  },
} as const;
