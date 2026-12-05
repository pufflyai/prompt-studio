import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { DrawingCanvasExample } from "../recipe-examples";

export default {
  title: "Recipes/Drawing canvas",
  fullscreen: true,
} satisfies CanvasMeta;

export const Canvas = {
  name: "Drawing canvas",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Drawing canvas">
      <DrawingCanvasExample />
    </Gallery>
  ),
} satisfies CanvasFrame;

export const BlankDrawing = {
  name: "Blank drawing",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Blank drawing">
      <DrawingCanvasExample empty />
    </Gallery>
  ),
} satisfies CanvasFrame;
