import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { DashboardRenderer, type DashboardWidget } from "@pstdio/ui-core/dashboard-renderer";
import { Chart, chartGeometry } from "@pstdio/ui-core/visualizations";
import { barY, defineChart } from "@tanstack/charts";
import { scaleBand } from "@tanstack/charts/scales/band";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { useState } from "react";
import { Gallery } from "../gallery-frame";
import { activity } from "../visualizations/visualization-data";

const releaseWidgets: DashboardWidget[] = [
  { id: "released", title: "Changes released", content: <output>60</output> },
  { id: "checks", title: "Checks passing", content: <output>97.8%</output> },
  { id: "incidents", title: "Open incidents", content: <output>2</output> },
  {
    id: "activity",
    title: "Release activity",
    wide: true,
    content: (
      <Chart
        ariaLabel="Changes per day"
        height="var(--pstdio-panel-min-height)"
        definition={defineChart({
          marks: [barY(activity, { radius: { end: chartGeometry.barRadius }, x: "day", y: "value" })],
          scales: { x: { scale: () => scaleBand().padding(0.24) }, y: { scale: scaleLinear, grid: true } },
        })}
      />
    ),
  },
  {
    id: "attention",
    title: "Needs attention",
    content: (
      <ul>
        <li>Investigate the flaky login check</li>
        <li>Review macOS signing on nightly</li>
      </ul>
    ),
  },
];

const ReleaseDashboard = () => {
  const [widgets, setWidgets] = useState(releaseWidgets);
  return <DashboardRenderer label="Release dashboard" widgets={widgets} onWidgetsChange={setWidgets} />;
};

export default {
  title: "Recipes/Dashboard",
  fullscreen: true,
} satisfies CanvasMeta;

export const Release = {
  name: "Editable release dashboard",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Release health">
      <ReleaseDashboard />
    </Gallery>
  ),
} satisfies CanvasFrame;

export const Summary = {
  name: "Read-only summary",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Release summary">
      <DashboardRenderer label="Release summary" widgets={releaseWidgets.slice(0, 3)} />
    </Gallery>
  ),
} satisfies CanvasFrame;
