import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { VisualizationGallery } from "../visualizations/visualization-gallery";
import { PaletteExamples } from "../visualizations/visualization-palettes";

export default {
  title: "Recipes/Visualizations",
  fullscreen: true,
} satisfies CanvasMeta;

export const Visualizations = {
  name: "Charts",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Charts">
      <VisualizationGallery />
    </Gallery>
  ),
} satisfies CanvasFrame;

export const Palettes = {
  name: "Chart palettes",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Chart palettes">
      <div className="pstdio-visualizations-grid">
        <PaletteExamples />
      </div>
    </Gallery>
  ),
} satisfies CanvasFrame;
