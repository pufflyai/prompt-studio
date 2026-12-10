import type { CanvasMeta } from "@pstdio/canvas";
import { createExamples } from "../../create-examples";
import { VisualizationFrame } from "./visualizations/visualization-frame";
import { VisualizationGallery } from "./visualizations/visualization-gallery";
import { AdvancedLineExamples } from "./visualizations/visualization-lines";
import { PaletteExamples } from "./visualizations/visualization-palettes";
import { PieExamples } from "./visualizations/visualization-parts";
import { AreaExamples, LineExamples } from "./visualizations/visualization-trends";

const meta = { fullscreen: true } satisfies CanvasMeta;
// The light, dark and custom-palette frames differ only by theme: pick the frame's theme instead.
const AllCharts = () => <VisualizationGallery />;

export const PieCharts = () => (
  <VisualizationFrame title="Pie and donut charts">
    <PieExamples />
  </VisualizationFrame>
);
export const AreaCharts = () => (
  <VisualizationFrame title="Area charts">
    <AreaExamples />
  </VisualizationFrame>
);
export const LinePlots = () => (
  <VisualizationFrame title="Line plots">
    <AdvancedLineExamples />
    <LineExamples />
  </VisualizationFrame>
);
export const Palettes = () => (
  <VisualizationFrame title="Visualization palettes">
    <PaletteExamples />
  </VisualizationFrame>
);

export const VisualizationsExamples = createExamples(meta, { AllCharts, PieCharts, AreaCharts, LinePlots, Palettes });
