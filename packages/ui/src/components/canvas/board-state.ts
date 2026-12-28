import type { CanvasCamera, CanvasPoint } from "./canvas.types";
export type BoardState = {
  x: number | null;
  y: number | null;
  selected: string | null;
  dragging: string | null;
  left: number | null;
  top: number | null;
  centerX: number | null;
  centerY: number | null;
  width: number | null;
  height: number | null;
};
export type BoardEvents = { highlight: { id: string } };
type Local = {
  camera: CanvasCamera;
  width: number;
  height: number;
  selected?: string;
  drag?: CanvasPoint & { id: string };
};
export interface LiveBoardAdapter {
  read(): Local;
  bounds(id: string): (CanvasPoint & { width: number; height: number }) | undefined;
  subscribe(listener: () => void): () => void;
  previewCamera(camera: CanvasCamera): void;
  cancelDrag(): void;
  onFrameInput?(listener: (input: CanvasPoint | "escape" | "leave") => void): () => void;
}
export const screenPoint = ({ x, y, zoom }: CanvasCamera, left: number, top: number) => ({
  x: x + left * zoom,
  y: y + top * zoom,
});
export const boardState = (local: Local, pointer: CanvasPoint | undefined, sharing: boolean): BoardState => {
  const {
    camera: { x, y, zoom },
    width,
    height,
    selected,
    drag,
  } = local;
  return {
    x: pointer ? (pointer.x - x) / zoom : null,
    y: pointer ? (pointer.y - y) / zoom : null,
    selected: selected ?? null,
    dragging: drag?.id ?? null,
    left: drag?.x ?? null,
    top: drag?.y ?? null,
    centerX: sharing ? (width / 2 - x) / zoom : null,
    centerY: sharing ? (height / 2 - y) / zoom : null,
    width: sharing ? width / zoom : null,
    height: sharing ? height / zoom : null,
  };
};
export const followCamera = (state: BoardState, width: number, height: number) => {
  const { centerX, centerY, width: w, height: h } = state;
  if (centerX === null || centerY === null || !w || !h || w <= 0 || h <= 0 || !width || !height) return;
  const zoom = Math.min(width / w, height / h, 4);
  const x = width / 2 - centerX * zoom,
    y = height / 2 - centerY * zoom;
  if (zoom >= 0.000001 && Number.isFinite(x) && Number.isFinite(y)) return { x, y, zoom };
};

// Keep this guard for the entire follow session, including new presenter snapshots.
export const followSession = () => {
  let last: CanvasCamera | undefined;
  return (board: LiveBoardAdapter, target: BoardState | null | undefined) => {
    const local = board.read();
    const same = (a: CanvasCamera) => a.x === local.camera.x && a.y === local.camera.y && a.zoom === local.camera.zoom;
    if (last && !same(last)) return "navigated";
    const camera = target && followCamera(target, local.width, local.height);
    if (!camera) return "ended";
    if (!same(camera)) board.previewCamera(camera);
    last = board.read().camera;
    return "following";
  };
};
export const presenterView = (views: { viewId: string; state: BoardState | null }[], following?: string) => {
  const active = views.filter((v) => v.state?.width);
  return (active.find((v) => v.viewId === following) ?? active[0])?.viewId;
};

// Do not interpolate across pointer opt-out, a different drag, or the end of a presentation.
export const interpolateBoard = (from: BoardState, to: BoardState, progress: number) => {
  if (progress >= 1) return to;
  const mix = (a: number | null, b: number | null) => (a === null || b === null ? b : a + (b - a) * progress);
  const sameDrag = from.dragging && from.dragging === to.dragging;
  return {
    ...to,
    x: mix(from.x, to.x),
    y: mix(from.y, to.y),
    left: sameDrag ? mix(from.left, to.left) : to.left,
    top: sameDrag ? mix(from.top, to.top) : to.top,
    centerX: mix(from.centerX, to.centerX),
    centerY: mix(from.centerY, to.centerY),
    width: mix(from.width, to.width),
    height: mix(from.height, to.height),
  };
};

export const presenceSummary = (people: readonly { self?: boolean; viewCount?: number }[]) => ({
  count: people.length + Number(!people.some((person) => person.self)),
  views: 1 + people.reduce((sum, person) => sum + (person.viewCount ?? 1), 0),
});

export const pointerPosition = (point: CanvasPoint, width: number, height: number) => {
  const x = Math.max(0, Math.min(point.x, width));
  const y = Math.max(0, Math.min(point.y, height));
  const horizontal = Math.sign(point.x - x);
  const vertical = Math.sign(point.y - y);
  const direction = ["↖", "↑", "↗", "←", "↖", "→", "↙", "↓", "↘"][4 + horizontal + vertical * 3];
  return { x, y, direction };
};
