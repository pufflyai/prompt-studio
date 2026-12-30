import type { FrameMessage } from "@pstdio/canvas";
import type { CanvasRuntime } from "../controller/runtime";

// Older project builds only report navigation. New builds can also report input inside a selected preview.
type NavigationMessage = Omit<FrameMessage, "type"> & {
  type: FrameMessage["type"] | "pointer" | "pointer-leave" | "escape";
};
const frameInput = (message: NavigationMessage, id: string, runtime: CanvasRuntime) => {
  if (message.type === "escape") return runtime.frameInput("escape");
  if (message.type === "pointer-leave") return runtime.frameInput("leave");
  if (message.type === "pointer") {
    if (Number.isFinite(message.x) && Number.isFinite(message.y))
      runtime.frameInput(runtime.frameAnchor(id, { x: message.x!, y: message.y! }));
    return;
  }
};
export const navigateFrame = (message: NavigationMessage, id: string, runtime: CanvasRuntime) => {
  if (runtime.selection.get() !== id) return;
  if (["pointer", "pointer-leave", "escape"].includes(message.type)) return frameInput(message, id, runtime);
  const delta = { x: message.deltaX ?? 0, y: message.deltaY ?? 0 };
  if (message.type === "pan") runtime.pan(delta);
  if (message.type === "reveal" && message.id) runtime.reveal(message.id);
  if (message.type !== "wheel" && message.type !== "focus") return;
  const anchor = runtime.frameAnchor(id, { x: message.x ?? 0, y: message.y ?? 0 });
  if (message.type === "focus") {
    const zoom = runtime.get().camera.zoom;
    runtime.revealRegion({ ...anchor, width: (message.width ?? 0) * zoom, height: (message.height ?? 0) * zoom });
    return;
  }
  if (message.zoom) runtime.zoom(Math.exp(-delta.y / 333), anchor);
  else runtime.pan({ x: -delta.x, y: -delta.y });
};
