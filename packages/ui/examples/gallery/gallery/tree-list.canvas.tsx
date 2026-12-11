import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { FileIconThemeTreeExamples } from "./tree-list/file-icon-theme-tree";
import { TreeListExamples } from "./tree-list/tree-list";
import { TreeListBranchNavigationExamples } from "./tree-list/tree-list-branch-navigation";
import { TreeListEmptyStateExamples } from "./tree-list/tree-list-empty-state";
import { TreeListFilesExamples } from "./tree-list/tree-list-files";
import { TreeListFixedGroupsExamples } from "./tree-list/tree-list-fixed-groups";
import { TreeListFooterExamples } from "./tree-list/tree-list-footer";
import { TreeListGroupsExamples } from "./tree-list/tree-list-groups";
import { TreeListKeyboardExamples } from "./tree-list/tree-list-keyboard";
import { TreeListMeasurementExamples } from "./tree-list/tree-list-measurement";
import { TreeListMenuExamples } from "./tree-list/tree-list-menu";
import { TreeListMotionExamples } from "./tree-list/tree-list-motion";
import { TreeListMoveExamples } from "./tree-list/tree-list-move";
import { TreeListOutlinerExamples } from "./tree-list/tree-list-outliner";
import { TreeListVirtualSortableExamples } from "./tree-list/tree-list-virtual-sortable";
import { TreeRowTagsExample } from "./tree-list/tree-row-tags";

export default {
  title: "Design system/Gallery/Tree list",
  description: "Tree list navigation, grouping, keyboard, motion, and editing states.",
} satisfies CanvasMeta;

export const Overview = {
  name: "Tree list",
  fullscreen: true,
  render: () => <Gallery fullscreen example={TreeListExamples} />,
} satisfies CanvasFrame;

export const BranchNavigation = {
  render: () => <Gallery title="Branch navigation" example={TreeListBranchNavigationExamples} />,
} satisfies CanvasFrame;

export const EmptyState = {
  render: () => <Gallery title="Empty state" example={TreeListEmptyStateExamples} />,
} satisfies CanvasFrame;

export const Files = {
  render: () => <Gallery title="Files" example={TreeListFilesExamples} />,
} satisfies CanvasFrame;

export const FileIconTheme = {
  render: () => <Gallery title="File icon theme" example={FileIconThemeTreeExamples} />,
} satisfies CanvasFrame;

export const FixedGroups = {
  name: "Fixed resource groups",
  render: () => <Gallery title="Fixed resource groups" example={TreeListFixedGroupsExamples} />,
} satisfies CanvasFrame;

export const Footer = {
  render: () => <Gallery title="Footer" example={TreeListFooterExamples} />,
} satisfies CanvasFrame;

export const Groups = {
  description:
    "Named sections support inline renaming and shared context actions. Hosts own group persistence and membership.",
  render: () => <Gallery title="Groups" example={TreeListGroupsExamples} />,
} satisfies CanvasFrame;

export const Keyboard = {
  render: () => <Gallery title="Keyboard" example={TreeListKeyboardExamples} />,
} satisfies CanvasFrame;

export const Measurement = {
  render: () => <Gallery title="Measurement" example={TreeListMeasurementExamples} />,
} satisfies CanvasFrame;

export const MenuRows = {
  render: () => <Gallery title="Menu rows" example={TreeListMenuExamples} />,
} satisfies CanvasFrame;

export const Motion = {
  render: () => <Gallery title="Motion" example={TreeListMotionExamples} />,
} satisfies CanvasFrame;

export const Move = {
  render: () => <Gallery title="Move" example={TreeListMoveExamples} />,
} satisfies CanvasFrame;

export const Outliner = {
  render: () => <Gallery title="Outliner" example={TreeListOutlinerExamples} />,
} satisfies CanvasFrame;

export const VirtualSortable = {
  render: () => <Gallery title="Virtual sortable" example={TreeListVirtualSortableExamples} />,
} satisfies CanvasFrame;

export const RowTags = {
  description:
    'Tags between a row\'s label and its count badge. Narrow the panel to see tags truncate; rows with more than two tags collapse the rest into "+N".',
  args: { width: 280 },
  controls: { width: { type: "number", label: "Panel width", min: 180, max: 420, step: 20 } },
  render: ({ width }) => (
    <Gallery title="Row tags">
      <TreeRowTagsExample width={width} />
    </Gallery>
  ),
} satisfies CanvasFrame;
