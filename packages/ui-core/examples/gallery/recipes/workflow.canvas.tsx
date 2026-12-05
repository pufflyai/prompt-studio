import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { WorkflowExample } from "../recipe-examples";

export default {
  title: "Recipes/Workflow",
  fullscreen: true,
} satisfies CanvasMeta;

export const Workflow = {
  name: "Workflow",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Workflow">
      <WorkflowExample />
    </Gallery>
  ),
} satisfies CanvasFrame;
