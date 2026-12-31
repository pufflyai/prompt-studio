import { frame, variants } from "../../example-frame";
import * as DataTableRendererExamples from "./data-table-renderer.examples";
import * as DataTableScrollingExamples from "./data-table-scrolling.examples";

export default { title: "Product/Reference/Native tables" };

export const MultipleSelection = {
  name: "Native data table",
  fullscreen: true,
  ...variants(DataTableRendererExamples.default, {
    "Multiple selection": DataTableRendererExamples.MultipleSelection,
    "Empty table with primary action": DataTableRendererExamples.EmptyWithAction,
    "Paged table with discovered columns": DataTableRendererExamples.DiscoveredPageColumns,
    "Paged groups retain expand controls": DataTableRendererExamples.CollapsiblePageGroups,
  }),
};

export const PinnedChrome = {
  name: "Pinned chrome",
  fullscreen: true,
  ...frame(DataTableScrollingExamples.default, DataTableScrollingExamples.PinnedChrome),
};
