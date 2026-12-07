import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { IconsExample } from "../recipe-examples";

export default {
  title: "Recipes/Themeable icons",
  fullscreen: true,
} satisfies CanvasMeta;

export const Icons = {
  name: "Themeable icons",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Themeable icons">
      <IconsExample />
    </Gallery>
  ),
} satisfies CanvasFrame;
