import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { ChartsExamples } from "./dashboards/charts";
import { DashboardExamples } from "./dashboards/dashboard";

export default {
  title: "Design system/Recipes/Dashboards",
  description: "Dashboards and charts.",
} satisfies CanvasMeta;

export const Charts = {
  description:
    "Shared TanStack charts with semantic colors, tooltips, and keyboard focus. Compare light, dark, and custom themes.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={ChartsExamples} />,
} satisfies CanvasFrame;

export const Dashboard = {
  description:
    "A controlled dashboard with caller-owned data. Edit to add, move, resize, and configure widgets. Horizontal drags swap positions; vertical drags insert near a row gap or rejoin a vacant row slot. Compact up is the default; Free placement preserves gaps. Apply updates the definition and Cancel discards the draft. Preview sizes and date filters belong to this example. The renderer is exported from @pstdio/ui/dashboard-renderer.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={DashboardExamples} />,
} satisfies CanvasFrame;
