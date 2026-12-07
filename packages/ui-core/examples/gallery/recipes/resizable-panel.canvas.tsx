import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { SplitPanel } from "../panels";

export default {
  title: "Recipes/Resizable panel",
  fullscreen: true,
} satisfies CanvasMeta;

export const Split = {
  name: "Resizable panel",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Resizable panel">
      <SplitPanel />
    </Gallery>
  ),
} satisfies CanvasFrame;
