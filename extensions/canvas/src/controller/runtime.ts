import { type CanvasZoomChange, zoomCanvas } from "@pstdio/ui/canvas";
import type { CanvasDefinition } from "../canvas-model";
import { createFrameStartupQueue } from "../frames/startup-queue";
import { type FrameTheme, initialCamera, type Layout, type LayoutChange, updateLayout } from "../layout";
import { createBoardControls } from "./board-controls";
import { frameAnchor, type ItemBounds, measureItem } from "./frame-bounds";
import { createFrameSelection } from "./frame-selection";
import {
  boundedCamera,
  boundedPoint,
  type Camera,
  fitCamera,
  type Point,
  revealCamera,
  samePoint,
  zoomAt,
} from "./geometry";
import { arrangeGrid, canvasBounds, defaultGridItems } from "./grid";

const createFrameForeground = (items: ReadonlyMap<string, HTMLElement>) => {
  let foreground: HTMLElement | undefined;
  return (id: string) => {
    const next = items.get(id);
    if (!next || foreground === next) return;
    foreground?.style.removeProperty("z-index");
    next.style.zIndex = "1";
    foreground = next;
  };
};

const subscribeToRuntime = (listeners: Set<() => void>, listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

// Which frames advertise editable parameters. A frame publishes this after it loads, so the
// Frame editor only opens for frames that have something to show.
const createEditableRegistry = () => {
  const values = new Map<string, boolean>();
  const listeners = new Set<() => void>();
  return {
    get: (id: string) => values.get(id) ?? false,
    set: (id: string, value: boolean) => {
      if ((values.get(id) ?? false) === value) return;
      values.set(id, value);
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => subscribeToRuntime(listeners, listener),
    dispose: () => {
      values.clear();
      listeners.clear();
    },
  };
};

const selectFrame = (selection: ReturnType<typeof createFrameSelection>, raise: (id: string) => void, id?: string) => {
  selection.select(id);
  if (id) raise(id);
};

const focusedRegionBounds = (target: HTMLElement, item: HTMLElement) => {
  // The temporary selection overlay can be taller than the viewport.
  const region = target.hasAttribute("data-canvas-select")
    ? (item.querySelector<HTMLElement>("[data-canvas-handle]") ?? target)
    : target;
  return region.getBoundingClientRect();
};

const measureFrames = (
  canvas: CanvasDefinition,
  get: () => Layout,
  items: Map<string, HTMLElement>,
  sizes: Map<string, ItemBounds>,
  moved: Set<string>,
  automatic: Set<string>,
  viewport: () => { width: number; height: number },
  schedule: () => void,
  reframe: () => void,
) => {
  let measuredViewport = { width: 0, height: 0 };
  return {
    register: (id: string, element: HTMLElement | null) => {
      if (!element) {
        items.delete(id);
        sizes.delete(id);
        return;
      }
      items.set(id, element);
      moved.add(id);
      schedule();
    },
    measure: () => {
      const view = viewport();
      let changed = view.width !== measuredViewport.width || view.height !== measuredViewport.height;
      measuredViewport = view;
      for (const [id, element] of items) {
        if (element.querySelector("[data-ui-canvas-loading]")) continue;
        const next = measureItem(element);
        const previous = sizes.get(id);
        changed ||= next.width !== previous?.width || next.height !== previous?.height;
        sizes.set(id, next);
      }
      if (changed && automatic.size) {
        arrangeGrid(canvas, get(), sizes, automatic, moved);
        schedule();
      }
      if (changed) {
        reframe();
        schedule();
      }
    },
  };
};
export const createCanvasRuntime = (
  canvas: CanvasDefinition,
  initial: Layout,
  save: (change: LayoutChange) => void,
) => {
  let layout = initial;
  const startup = createFrameStartupQueue();
  const selection = createFrameSelection(canvas.items.map((item) => item.id));
  let shell: HTMLElement | undefined, stage: HTMLElement | undefined;
  let frame = 0,
    focusFrame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let changes: LayoutChange = {};
  const items = new Map<string, HTMLElement>();
  const raise = createFrameForeground(items);
  const editable = createEditableRegistry();
  const sizes = new Map<string, ItemBounds>();
  const moved = new Set<string>();
  const automatic = defaultGridItems(canvas, initial);
  const listeners = new Set<() => void>();
  let cameraDirty = true;
  let framing: { kind: "all" } | { kind: "item"; id: string } | undefined;

  const paint = () => {
    frame = 0;
    if (stage && cameraDirty) {
      const { x, y, zoom } = layout.camera;
      stage.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
      cameraDirty = false;
    }
    for (const id of moved) {
      const position = controls.preview(id);
      const item = items.get(id);
      if (item && position) item.style.transform = `translate(${position.x}px, ${position.y}px)`;
    }
    moved.clear();
    for (const listener of listeners) listener();
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(paint);
  };
  const flush = () => {
    clearTimeout(timer);
    if (dirty) {
      const patch = changes;
      changes = {};
      dirty = false;
      save(structuredClone(patch));
    }
  };
  const changed = () => {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(flush, 300);
    schedule();
  };
  const camera = (next: Camera, retainFraming = false) => {
    if (!retainFraming) framing = undefined;
    layout = { ...layout, camera: boundedCamera(next) };
    cameraDirty = true;
    changes.camera = layout.camera;
    changed();
  };
  const viewport = () => ({ width: shell?.clientWidth ?? 1, height: shell?.clientHeight ?? 1 });
  const reframe = () => {
    if (!framing) return;
    const rect = canvasBounds(canvas, layout, sizes, framing.kind === "item" ? framing.id : undefined);
    const view = viewport();
    const zoom = layout.camera.zoom;
    if (framing.kind === "all" || rect.width * zoom > view.width - 48 || rect.height * zoom > view.height - 48) {
      camera(fitCamera(rect, view), true);
      return;
    }
    camera(
      {
        zoom,
        x: (view.width - rect.width * zoom) / 2 - rect.x * zoom,
        y: (view.height - rect.height * zoom) / 2 - rect.y * zoom,
      },
      true,
    );
  };
  const reveal = (id: string) => {
    if (!items.has(id)) return;
    selection.select(id);
    raise(id);
    framing = { kind: "item", id };
    reframe();
  };
  const move = (id: string, delta: Point) => {
    const current = layout.positions[id];
    if (!current) return;
    automatic.delete(id);
    framing = undefined;
    layout = {
      ...layout,
      positions: { ...layout.positions, [id]: boundedPoint({ x: current.x + delta.x, y: current.y + delta.y }) },
    };
    changes.positions = { ...changes.positions, [id]: layout.positions[id] };
    moved.add(id);
    changed();
  };
  const controls = createBoardControls(
    () => layout,
    selection,
    viewport,
    listeners,
    moved,
    sizes,
    schedule,
    move,
    flush,
    (next) => {
      flush();
      framing = undefined;
      layout = { ...layout, camera: boundedCamera(next) };
      cameraDirty = true;
      schedule();
    },
  );
  return {
    startup,
    selection,
    editable,
    select: (id?: string) => selectFrame(selection, raise, id),
    get: () => layout,
    subscribe: (listener: () => void) => subscribeToRuntime(listeners, listener),
    mount: (element: HTMLElement, content: HTMLElement) => {
      shell = element;
      stage = content;
      schedule();
    },
    ...measureFrames(canvas, () => layout, items, sizes, moved, automatic, viewport, schedule, reframe),
    elements: () => [...items.values()],
    camera,
    pan: (delta: Point) => camera({ ...layout.camera, x: layout.camera.x + delta.x, y: layout.camera.y + delta.y }),
    frameAnchor: (id: string, point: Point) => frameAnchor(layout, sizes, id, point),
    zoomChange: (change: CanvasZoomChange) =>
      camera(zoomCanvas(layout.camera, change, { minZoom: 0.000001, maxZoom: 4 })),
    zoom: (factor: number, anchor?: Point) => {
      const view = viewport();
      camera(zoomAt(layout.camera, anchor ?? { x: view.width / 2, y: view.height / 2 }, layout.camera.zoom * factor));
    },
    ...controls,
    move,
    setTheme: (id: string, theme: FrameTheme) => {
      if (!layout.positions[id]) return;
      layout = { ...layout, themes: { ...layout.themes, [id]: theme } };
      changes.themes = { ...changes.themes, [id]: theme };
      changed();
    },
    fit: () => {
      if (!canvas.items.length) return;
      framing = { kind: "all" };
      reframe();
    },
    reset: () => camera(initialCamera),
    reveal,
    revealRegion: (rect: { x: number; y: number; width: number; height: number }) => {
      const next = revealCamera(layout.camera, rect, viewport());
      if (next.x !== layout.camera.x || next.y !== layout.camera.y) camera(next);
    },
    revealFocus: (target: HTMLElement) => {
      const item = target.closest<HTMLElement>("[data-canvas-item]");
      if (!item || !shell) return;
      raise(item.dataset.canvasItem!);
      cancelAnimationFrame(focusFrame);
      focusFrame = requestAnimationFrame(() => {
        if (!shell || !target.isConnected || !target.contains(document.activeElement)) return;
        const rect = focusedRegionBounds(target, item);
        const view = shell.getBoundingClientRect();
        const next = revealCamera(
          layout.camera,
          { x: rect.left - view.left, y: rect.top - view.top, width: rect.width, height: rect.height },
          viewport(),
        );
        if (next.x !== layout.camera.x || next.y !== layout.camera.y) camera(next);
        shell.scrollLeft = 0;
        shell.scrollTop = 0;
      });
    },
    // Shows a layout from elsewhere. Unsaved changes stay on top. Passing the current positions keeps grid frames
    // arranged, and passing the current camera keeps a fit or reveal following resized frames.
    replace: (next: Layout) => {
      const kept = next.positions === layout.positions;
      if (next.camera !== layout.camera) framing = undefined;
      layout = updateLayout(next, changes, canvas.items);
      cameraDirty = true;
      for (const item of canvas.items) {
        moved.add(item.id);
        const point = layout.positions[item.id];
        if (!kept && !samePoint(point, item.position)) automatic.delete(item.id);
      }
      if (automatic.size) arrangeGrid(canvas, layout, sizes, automatic, moved);
      schedule();
    },
    flush,
    dispose: () => {
      startup.dispose();
      selection.dispose();
      flush();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(focusFrame);
      frame = focusFrame = 0;
      framing = undefined;
      cameraDirty = true;
      listeners.clear();
      items.clear();
      editable.dispose();
      sizes.clear();
    },
  };
};
export type CanvasRuntime = ReturnType<typeof createCanvasRuntime>;
