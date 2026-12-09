import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { DataTableExamples } from "./data-table/data-table";
import { DataTableChartsExamples } from "./data-table/data-table-charts";
import { DataTableColorScaleExamples } from "./data-table/data-table-color-scale";
import { DataTableDisplayExamples } from "./data-table/data-table-display";
import { DataTableDisplayMenuExamples } from "./data-table/data-table-display-menu";
import { DataTableDraftTransactionsExamples } from "./data-table/data-table-draft-transactions";
import { DataTableImagesExamples } from "./data-table/data-table-images";
import { DataTableJsonExamples } from "./data-table/data-table-json";
import { DataTableLiveExamples } from "./data-table/data-table-live";
import { DataTableMenuRefreshExamples } from "./data-table/data-table-menu-refresh";
import { DataTableSkeletonExamples } from "./data-table/data-table-skeleton";
import { DataTableValueRenderersExamples } from "./data-table/data-table-value-renderers";
import { DataTableViewControlsExamples } from "./data-table/data-table-view-controls";

export default {
  title: "Design system/Gallery/Data table",
  description: "Data table display, editing, live updates, and value renderers.",
} satisfies CanvasMeta;

export const Overview = {
  name: "Data table",
  fullscreen: true,
  render: () => <Gallery fullscreen example={DataTableExamples} />,
} satisfies CanvasFrame;

export const InlineCharts = {
  description:
    "Inline history and thicker full-width comparison bars with rounded outer ends and square baselines. Bars stay grouped with gaps at most half their thickness; Compact uses fuller bars with a tighter gap. Bar labels stay in tooltips. Hover a bar or history point for its measurement; focus a chart for all measurements. Choose Expanded or Compact, or change Row height in Display. Memory includes zeroes; Changes includes signed bars.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={DataTableChartsExamples} />,
} satisfies CanvasFrame;

export const ColorScales = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={DataTableColorScaleExamples} />,
} satisfies CanvasFrame;

export const DisplayMenu = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={DataTableDisplayMenuExamples} />,
} satisfies CanvasFrame;

export const DisplaySettings = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={DataTableDisplayExamples} />,
} satisfies CanvasFrame;

export const DraftTransactions = {
  render: () => <Gallery title="Draft transactions" example={DataTableDraftTransactionsExamples} />,
} satisfies CanvasFrame;

export const ImageColumns = {
  description: "Image cells with single photos, galleries, round logos and a broken image. Synthetic data only.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={DataTableImagesExamples} />,
} satisfies CanvasFrame;

export const JsonCells = {
  name: "JSON cells",
  render: () => <Gallery title="JSON cells" example={DataTableJsonExamples} />,
} satisfies CanvasFrame;

export const LiveUpdates = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={DataTableLiveExamples} />,
} satisfies CanvasFrame;

export const MenuRefresh = {
  render: () => <Gallery title="Menu refresh" example={DataTableMenuRefreshExamples} />,
} satisfies CanvasFrame;

export const Loading = {
  render: () => <Gallery title="Loading" example={DataTableSkeletonExamples} />,
} satisfies CanvasFrame;

export const ValueRenderers = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={DataTableValueRenderersExamples} />,
} satisfies CanvasFrame;

export const ViewControls = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={DataTableViewControlsExamples} />,
} satisfies CanvasFrame;
