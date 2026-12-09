import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { AdvancedFilterExamples } from "./collection-view/advanced-filter";
import { AdvancedFilterMenuExamples } from "./collection-view/advanced-filter-menu";
import { CollectionFilterExamples } from "./collection-view/collection-filter";
import { CollectionViewBarExamples } from "./collection-view/collection-view-bar";
import { CollectionViewCriteriaExamples } from "./collection-view/collection-view-criteria";
import { CollectionViewTabsExamples } from "./collection-view/collection-view-tabs";
import { DisplayMenuSelectExamples } from "./collection-view/display-menu-select";
import { DisplaySortControlExamples } from "./collection-view/display-sort-control";
import { FilterBubbleSelectionExamples } from "./collection-view/filter-bubble-selection";
import { FilterMenuExamples } from "./collection-view/filter-menu";
import { ViewFilterRuleEditorExamples } from "./collection-view/view-filter-rule-editor";

export default {
  title: "Design system/Recipes/Collection view",
  description: "Saved views, filters, sorting, and display settings.",
} satisfies CanvasMeta;

export const CollectionViewBar = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={CollectionViewBarExamples} />,
} satisfies CanvasFrame;

export const AdvancedFilter = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={AdvancedFilterExamples} />,
} satisfies CanvasFrame;

export const AdvancedFilterMenu = {
  render: () => <Gallery title="Advanced filter menu" example={AdvancedFilterMenuExamples} />,
} satisfies CanvasFrame;

export const CollectionFilter = {
  render: () => <Gallery title="Collection filter" example={CollectionFilterExamples} />,
} satisfies CanvasFrame;

export const FilterRow = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={CollectionViewCriteriaExamples} />,
} satisfies CanvasFrame;

export const ViewTabs = {
  render: () => <Gallery title="View tabs" example={CollectionViewTabsExamples} />,
} satisfies CanvasFrame;

export const DisplaySortControl = {
  render: () => <Gallery title="Display sort control" example={DisplaySortControlExamples} />,
} satisfies CanvasFrame;

export const DisplaySelect = {
  render: () => <Gallery title="Display select" example={DisplayMenuSelectExamples} />,
} satisfies CanvasFrame;

export const FilterBubbleSelection = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={FilterBubbleSelectionExamples} />,
} satisfies CanvasFrame;

export const FilterMenu = {
  render: () => <Gallery title="Filter menu" example={FilterMenuExamples} />,
} satisfies CanvasFrame;

export const ViewFilterRuleEditor = {
  render: () => <Gallery title="View filter rule editor" example={ViewFilterRuleEditorExamples} />,
} satisfies CanvasFrame;
