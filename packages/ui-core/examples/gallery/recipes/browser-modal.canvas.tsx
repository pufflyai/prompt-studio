import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { BrowserModalExamples } from "../browser-modal";
import { Gallery } from "../gallery-frame";

export default {
  title: "Recipes/Browser modal",
  fullscreen: true,
} satisfies CanvasMeta;

export const Commands = {
  name: "Browser modal",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Browser modal">
      <BrowserModalExamples />
    </Gallery>
  ),
} satisfies CanvasFrame;
