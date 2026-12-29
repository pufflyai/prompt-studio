import type { Layout } from "../layout";
import type { ItemBounds } from "./frame-bounds";
import type { createFrameSelection } from "./frame-selection";
import { boundedPoint, type Camera, type Point, samePoint } from "./geometry";
export const createBoardControls = (
  get: () => Layout,
  selection: ReturnType<typeof createFrameSelection>,
  viewport: () => { width: number; height: number },
  listeners: Set<() => void>,
  moved: Set<string>,
  sizes: Map<string, ItemBounds>,
  schedule: () => void,
  move: (id: string, delta: Point) => void,
  flush: () => void,
  previewCamera: (next: Camera) => void,
) => {
  let drag: (Point & { id: string }) | undefined;
  let active: string | undefined;
  let startPoint: Point | undefined;
  const inputs = new Set<(input: Point | "escape" | "leave") => void>();
  const preview = (id: string) => (drag?.id === id ? drag : get().positions[id]);
  const board = {
    onFrameInput(listener: (input: Point | "escape" | "leave") => void) {
      inputs.add(listener);
      return () => {
        inputs.delete(listener);
      };
    },
    read: () => ({ camera: get().camera, selected: selection.get(), drag, ...viewport() }),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      const deselect = selection.subscribe(listener);
      return () => {
        listeners.delete(listener);
        deselect();
      };
    },
    previewCamera,
    cancelDrag() {
      active = undefined;
      if (!drag) return;
      moved.add(drag.id);
      drag = undefined;
      schedule();
    },
    bounds(id: string) {
      const position = preview(id);
      const size = sizes.get(id);
      return position && size ? { x: position.x, y: position.y, width: size.width, height: size.height } : undefined;
    },
  };
  return {
    board,
    frameInput(input: Point | "escape" | "leave") {
      for (const listener of inputs) listener(input);
    },
    preview,
    beginDrag(id: string) {
      const initial = get().positions[id];
      startPoint = initial;
      drag = undefined;
      active = id;
    },
    dragBy(delta: Point) {
      if (!drag && active && startPoint && (delta.x || delta.y)) drag = { id: active, ...startPoint };
      if (!drag) return;
      drag = { id: drag.id, ...boundedPoint({ x: drag.x + delta.x, y: drag.y + delta.y }) };
      moved.add(drag.id);
      schedule();
    },
    endDrag() {
      const last = drag;
      board.cancelDrag();
      if (!last || !startPoint || samePoint(last, startPoint)) return;
      const start = get().positions[last.id];
      if (!start || samePoint(last, start)) return;
      move(last.id, { x: last.x - start.x, y: last.y - start.y });
      flush();
    },
  };
};
