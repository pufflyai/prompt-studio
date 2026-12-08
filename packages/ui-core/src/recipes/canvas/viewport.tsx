import {
  type CanvasRect,
  createConnect,
  createMove,
  createResize,
  createViewport,
  definePrimitive,
  live,
  type MoveDraft,
  type ResizeBox,
  type ResizeDraft,
  type ResizeHandle,
} from "@ui-sdk/core";
import { Button } from "@ui-sdk/react/button";
import { createParts, usePart, usePrimitive } from "@ui-sdk/react/primitive";
import {
  type ComponentPropsWithRef,
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";
import { Bubble } from "../../components/bubble";
import { IconButton } from "../../components/icon-button";

interface Point {
  x: number;
  y: number;
}
export const canvasBounds = (items: readonly { x: number; y: number; width: number; height: number }[]) =>
  items.length
    ? {
        left: Math.min(...items.map(({ x }) => x)),
        top: Math.min(...items.map(({ y }) => y)),
        right: Math.max(...items.map(({ x, width }) => x + width)),
        bottom: Math.max(...items.map(({ y, height }) => y + height)),
      }
    : undefined;

export const wirePath = (from: Point, to: Point) => {
  const offset = Math.max(20, Math.abs(to.x - from.x) / 2);
  return `M ${from.x} ${from.y} C ${from.x + offset} ${from.y} ${to.x - offset} ${to.y} ${to.x} ${to.y}`;
};

interface ViewportOptions {
  pointOf?: (port: string, positionOf: (id: string) => Point | undefined) => Point | undefined;
  canConnect?: (from: string, to: string) => boolean;
  onConnect?: (from: string, to: string) => boolean;
  positions?: Record<string, Point>;
  boxes?: Record<string, ResizeBox>;
  onMove?: (positions: Record<string, Point>) => void;
  onResize?: (boxes: Record<string, ResizeBox>) => void;
  itemLabel?: (id: string) => string | undefined;
  panOnPointerDown?: boolean;
}

const initialViewport = { x: 0, y: 0, zoom: 1 };
const emptyPositions: Record<string, Point> = {};
const emptyBoxes: Record<string, ResizeBox> = {};
const geometry = (options: ViewportOptions) => ({
  positions: options.positions ?? options.boxes ?? emptyPositions,
  boxes: options.boxes ?? emptyBoxes,
});
const fitOptions = { padding: { top: 36, right: 36, bottom: 76, left: 36 }, maxZoom: 1.6 };
const primitive = definePrimitive({
  name: "diagram-viewport",
  options: {
    pointOf: "callback",
    canConnect: "callback",
    onConnect: "callback",
    positions: "value",
    onMove: "callback",
    boxes: "value",
    onResize: "callback",
    itemLabel: "callback",
    panOnPointerDown: "boolean",
  },
  state: (options: ViewportOptions) => ({
    viewport: initialViewport,
    connecting: null as import("@ui-sdk/core").ConnectDraft | null,
    moving: null as MoveDraft | null,
    resizing: null as ResizeDraft | null,
    ...geometry(options),
  }),
  sync: geometry,
  live: ["viewport", "connecting", "moving", "positions", "boxes", "resizing"],
  api: (context) => {
    const viewport = createViewport(context, { key: "viewport", surface: () => context.element("root") });
    const resize = createResize(context, {
      boxes: (state) => state.boxes,
      draft: "resizing",
      scale: () => viewport.get().zoom,
      label: (id) => context.options().itemLabel?.(id),
      disabled: () => !context.options().onResize,
      set: (boxes) => {
        const onResize = context.options().onResize;
        if (!onResize) return false;
        context.store.set({ boxes, positions: boxes });
        onResize(boxes);
        return true;
      },
    });
    const positionOf = (id: string) => {
      const { moving, positions, resizing } = context.store.get();
      if (resizing?.key === id) return resizing.box;
      if (!Object.hasOwn(positions, id)) return undefined;
      const point = positions[id];
      return point && moving?.keys.includes(id) ? { x: point.x + moving.dx, y: point.y + moving.dy } : point;
    };
    return {
      viewport,
      panFromSurface: (event: PointerEvent) => {
        if (context.options().panOnPointerDown !== false) viewport.pointerdown(event);
      },
      resize,
      positionOf,
      pointOf: (port: string) => context.options().pointOf?.(port, positionOf),
      move: createMove(context, {
        key: "positions",
        draft: "moving",
        scale: () => viewport.get().zoom,
        label: (id) => context.options().itemLabel?.(id),
        disabled: () => !context.options().onMove,
        set: (positions) => {
          const onMove = context.options().onMove;
          if (!onMove) return false;
          context.store.set({ positions });
          onMove(positions);
          return true;
        },
      }),
      connect: createConnect(context, {
        slot: "port",
        draft: "connecting",
        point: (x, y) => viewport.toCanvas(x, y),
        canConnect: (from, to) => context.options().canConnect?.(from, to) ?? false,
        connect: (from, to) => context.options().onConnect?.(from, to) ?? false,
      }),
    };
  },
  slots: (slot) => ({
    root: slot({
      on: {
        wheel: (event, { api }) => api.viewport.wheel(event),
        pointerdown: (event, { el, api }) => {
          if (event.target === el) api.panFromSurface(event);
        },
        keydown: (event, { el, api }) => {
          if (event.target === el) api.viewport.keydown(event);
        },
      },
      bind: (el, { api }) => api.viewport.bindPan(el),
    }),
    world: slot({ live: live((state, { api }) => ({ style: api.viewport.style(state) })) }),
    item: slot<{ value: string }>({
      props: { value: "string" },
      live: live((state, { api, key }) => {
        const point = api.positionOf(key);
        const box = Object.hasOwn(state.boxes, key) ? api.resize.box(state, key) : undefined;
        return {
          style: point
            ? `left:${point.x}px;top:${point.y}px;${box ? `width:${box.width}px;height:${box.height}px` : ""}`
            : undefined,
          "data-moving": api.move.dragging(state, key) ? "" : undefined,
          "data-resizing": api.resize.dragging(state, key) ? "" : undefined,
        };
      }),
      on: {
        pointerdown: (event, { el, api, key }) => {
          if (
            !el ||
            (event.target instanceof Element &&
              event.target.closest("[data-slot=diagram-viewport-port], [data-resize-handle], input"))
          )
            return;
          api.move.pointerdown(event, key, el);
        },
        keydown: (event, { el, api, key }) => {
          if (event.target === el) api.move.keydown(event, key);
        },
      },
    }),
    resizeHandle: slot<{ id: string; box: string; handle: ResizeHandle }>({
      props: { id: "id", box: "string", handle: "string" },
      attrs: (_state, { api, props }) => api.resize.handleAttrs(props.handle),
      on: {
        pointerdown: (event, { api, props, el }) => {
          if (el) api.resize.pointerdown(event, props.box, props.handle, el);
        },
        keydown: (event, { api, props }) => api.resize.keydown(event, props.box, props.handle),
      },
    }),
    port: slot<{ value: string }>({
      props: { value: "string" },
      live: live((state, { api, key }) => ({ "data-connect": api.connect.role(state, key) })),
      on: {
        pointerdown: (event, { el, api, key }) => {
          if (el) api.connect.pointerdown(event, key, el);
        },
        keydown: (event, { api, key }) => {
          if (api.connect.keydown(event)) return;
          if (key.endsWith(":out") && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            api.connect.start(key);
          }
        },
      },
    }),
    draft: slot({
      live: live((state, { api }) => {
        const draft = state.connecting;
        if (!draft) return { d: "" };
        const from = api.pointOf(draft.from);
        const to = draft.to ? api.pointOf(draft.to) : draft;
        return { d: from && to ? wirePath(from, to) : "" };
      }),
    }),
    wire: slot<{ value: string; from: string; to: string }>({
      props: { value: "string", from: "string", to: "string" },
      live: live((_state, { api, props }) => {
        const start = api.pointOf(props.from);
        const end = api.pointOf(props.to);
        return { d: start && end ? wirePath(start, end) : "" };
      }),
    }),
  }),
});
const parts = createParts(primitive, {
  root: "div",
  world: "div",
  item: "div",
  resizeHandle: "button",
  port: "button",
  draft: "path",
  wire: "path",
});
export const CanvasItem = (props: ComponentPropsWithRef<"div"> & { value: string }) => <parts.Item {...props} />;
export const CanvasResizeHandle = (
  props: ComponentPropsWithRef<"button"> & { id: string; box: string; handle: ResizeHandle },
) => <parts.ResizeHandle {...props} />;
export const CanvasPort = parts.Port;
export const CanvasDraftWire = parts.Draft;
export const CanvasWire = parts.Wire;
export interface CanvasViewportHandle {
  visible: () => CanvasRect;
  toCanvas: (x: number, y: number) => Point;
  zoomBy: (factor: number, at?: Point) => void;
  fit: () => void;
}

export interface CanvasViewportProps extends ViewportOptions {
  label: string;
  fill?: boolean;
  background?: "grid" | "plain";
  fitBounds?: CanvasRect;
  ref?: Ref<CanvasViewportHandle>;
  surfaceProps?: Pick<
    ComponentPropsWithRef<"div">,
    "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onKeyDown"
  >;
  children: (toCanvas: (x: number, y: number) => Point) => ReactNode;
}

export const CanvasViewport = ({
  label,
  children,
  fitBounds,
  fill,
  background = "grid",
  ref,
  surfaceProps,
  ...options
}: CanvasViewportProps) => {
  const handle = usePrimitive(primitive, options);
  const { viewport } = handle.api;
  const surface = useRef<HTMLDivElement>(null);
  const lastFit = useRef<ReturnType<typeof viewport.get>>(null);
  const fit = () => {
    if (fitBounds) viewport.fit(fitBounds, fitOptions);
    else viewport.setViewport(initialViewport);
    lastFit.current = viewport.get();
  };
  useImperativeHandle(ref, () => ({
    visible: viewport.visible,
    toCanvas: viewport.toCanvas,
    zoomBy: viewport.zoomBy,
    fit,
  }));
  useLayoutEffect(() => {
    const element = surface.current;
    if ((!fill && lastFit.current) || !fitBounds || !element) return;
    const observer = new ResizeObserver(() => {
      if (!element.clientWidth || !element.clientHeight) return;
      const previous = lastFit.current;
      const current = viewport.get();
      // Fill the available pane as the workbench opens, then preserve manual pan and zoom.
      if (previous && (previous.x !== current.x || previous.y !== current.y || previous.zoom !== current.zoom)) return;
      viewport.fit(fitBounds, fitOptions);
      lastFit.current = viewport.get();
      if (!fill) observer.disconnect();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [fill, fitBounds, viewport]);
  const frame = usePart(
    handle,
    "root",
    {},
    {
      role: "region",
      ref: surface,
      className: "pstdio-diagram-frame",
      tabIndex: 0,
      "aria-label": label,
      ...surfaceProps,
      children: <parts.World className="pstdio-diagram-world">{children(viewport.toCanvas)}</parts.World>,
    },
  );
  return (
    <div className="pstdio-diagram-viewport" data-fill={fill || undefined} data-background={background}>
      {frame}
      <Bubble className="pstdio-diagram-zoom" role="group" aria-label="Canvas zoom">
        <IconButton className="pstdio-action-quiet" onClick={() => viewport.zoomBy(0.8)} aria-label="Zoom out">
          −
        </IconButton>
        <IconButton className="pstdio-action-quiet" onClick={() => viewport.zoomBy(1.25)} aria-label="Zoom in">
          +
        </IconButton>
        <Button className="pstdio-action-quiet" onClick={fit}>
          {fitBounds ? "Fit to content" : "Reset view"}
        </Button>
      </Bubble>
    </div>
  );
};
