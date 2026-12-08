import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { TimelineExample } from "../media-timeline-example";

export default {
  title: "Recipes/Timeline",
  fullscreen: true,
} satisfies CanvasMeta;

export const Timeline = {
  name: "Timeline",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme}>
      <TimelineExample />
    </Gallery>
  ),
} satisfies CanvasFrame;
