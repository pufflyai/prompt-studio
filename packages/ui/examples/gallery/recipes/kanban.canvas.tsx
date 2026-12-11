import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { CollectionBadgeExamples } from "./kanban/collection-badge";
import { DisplayMenuExamples } from "./kanban/display-menu";
import { FilteredGroupsExamples } from "./kanban/filtered-groups";
import { KanbanRendererExamples } from "./kanban/kanban-renderer";
import { KanbanRendererBoardExamples } from "./kanban/kanban-renderer-board";
import { KanbanRendererCardExamples } from "./kanban/kanban-renderer-card";
import { KanbanRendererCardGesturesExamples } from "./kanban/kanban-renderer-card-gestures";
import { KanbanRendererCardStabilityExamples } from "./kanban/kanban-renderer-card-stability";
import { kanbanCreateDialogStates } from "./kanban/kanban-renderer-create-dialog";
import { KanbanRendererDraggingExamples } from "./kanban/kanban-renderer-dragging";
import { KanbanRendererLargeBoardExamples } from "./kanban/kanban-renderer-large-board";
import { KanbanRendererListExamples } from "./kanban/kanban-renderer-list";
import { KanbanRendererLiveOptionsExamples } from "./kanban/kanban-renderer-live-options";
import { KanbanRendererRegressionsExamples } from "./kanban/kanban-renderer-regressions";
import { KanbanRendererScrollingExamples } from "./kanban/kanban-renderer-scrolling";
import { KanbanRendererSkeletonExamples } from "./kanban/kanban-renderer-skeleton";
import { KanbanRendererViewControlsExamples } from "./kanban/kanban-renderer-view-controls";
import { PagedBoardExamples } from "./kanban/paged-board";
import { ResourceListDesignExamples } from "./kanban/resource-list-design";
import { ResourceListRendererExamples } from "./kanban/resource-list-renderer";

export default {
  title: "Design system/Recipes/Kanban",
  description: "Boards, cards, lists, creation, dragging, and resource lists.",
} satisfies CanvasMeta;

export const Overview = {
  name: "Kanban renderer",
  fullscreen: true,
  render: () => <Gallery fullscreen example={KanbanRendererExamples} />,
} satisfies CanvasFrame;

export const Board = {
  render: () => <Gallery title="Board" example={KanbanRendererBoardExamples} />,
} satisfies CanvasFrame;

export const Card = {
  render: () => <Gallery title="Card" example={KanbanRendererCardExamples} />,
} satisfies CanvasFrame;

export const CardGestures = {
  render: () => <Gallery title="Card gestures" example={KanbanRendererCardGesturesExamples} />,
} satisfies CanvasFrame;

export const CardStability = {
  render: () => <Gallery title="Card stability" example={KanbanRendererCardStabilityExamples} />,
} satisfies CanvasFrame;

export const CreateDialog = {
  name: "Create dialog",
  fullscreen: true,
  render: () => <Gallery fullscreen example={kanbanCreateDialogStates.Empty} />,
} satisfies CanvasFrame;

export const CreateDialogPrefilledFromColumn = {
  name: "Create dialog · prefilled from column",
  fullscreen: true,
  render: () => <Gallery fullscreen example={kanbanCreateDialogStates.PrefilledFromColumn} />,
} satisfies CanvasFrame;

export const CreateDialogLongDescription = {
  name: "Create dialog · long description",
  fullscreen: true,
  render: () => <Gallery fullscreen example={kanbanCreateDialogStates.LongDescription} />,
} satisfies CanvasFrame;

export const CreateDialogSubmitting = {
  name: "Create dialog · submitting",
  fullscreen: true,
  render: () => <Gallery fullscreen example={kanbanCreateDialogStates.Submitting} />,
} satisfies CanvasFrame;

export const CreateDialogSubmitError = {
  name: "Create dialog · submit error",
  fullscreen: true,
  render: () => <Gallery fullscreen example={kanbanCreateDialogStates.SubmitError} />,
} satisfies CanvasFrame;

export const CreateDialogAttributesOnly = {
  name: "Create dialog · attributes only",
  fullscreen: true,
  render: () => <Gallery fullscreen example={kanbanCreateDialogStates.AttributesOnly} />,
} satisfies CanvasFrame;

export const CreateDialogRetainedDraft = {
  name: "Create dialog · retained draft",
  fullscreen: true,
  render: () => <Gallery fullscreen example={kanbanCreateDialogStates.RetainedDraft} />,
} satisfies CanvasFrame;

export const CreateDialogRememberedCreateAction = {
  name: "Create dialog · remembered create action",
  fullscreen: true,
  render: () => <Gallery fullscreen example={kanbanCreateDialogStates.RememberedCreateAction} />,
} satisfies CanvasFrame;

export const CreateDialogInspectOrRecover = {
  name: "Create dialog · inspect or recover",
  fullscreen: true,
  render: () => <Gallery fullscreen example={kanbanCreateDialogStates.InspectOrRecover} />,
} satisfies CanvasFrame;

export const CreateDialogPendingBoardCreation = {
  name: "Create dialog · pending board creation",
  fullscreen: true,
  render: () => <Gallery fullscreen example={kanbanCreateDialogStates.PendingBoardCreation} />,
} satisfies CanvasFrame;

export const Dragging = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={KanbanRendererDraggingExamples} />,
} satisfies CanvasFrame;

export const LargeBoard = {
  render: () => <Gallery title="Large board" example={KanbanRendererLargeBoardExamples} />,
} satisfies CanvasFrame;

export const List = {
  render: () => <Gallery title="List" example={KanbanRendererListExamples} />,
} satisfies CanvasFrame;

export const LiveOptions = {
  description:
    "Regression story for live enum option updates. Excluded from agent manifests so agents use the canonical Kanban Renderer stories.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={KanbanRendererLiveOptionsExamples} />,
} satisfies CanvasFrame;

export const RegressionCases = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={KanbanRendererRegressionsExamples} />,
} satisfies CanvasFrame;

export const ColumnScrolling = {
  render: () => <Gallery title="Column scrolling" example={KanbanRendererScrollingExamples} />,
} satisfies CanvasFrame;

export const Loading = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={KanbanRendererSkeletonExamples} />,
} satisfies CanvasFrame;

export const ViewControls = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={KanbanRendererViewControlsExamples} />,
} satisfies CanvasFrame;

export const PagedBoard = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={PagedBoardExamples} />,
} satisfies CanvasFrame;

export const CollectionBadgeList = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={CollectionBadgeExamples} />,
} satisfies CanvasFrame;

export const DisplayMenu = {
  render: () => <Gallery title="Display menu" example={DisplayMenuExamples} />,
} satisfies CanvasFrame;

export const FilteredGroups = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={FilteredGroupsExamples} />,
} satisfies CanvasFrame;

export const ResourceList = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ResourceListRendererExamples} />,
} satisfies CanvasFrame;

export const ResourceListDesign = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ResourceListDesignExamples} />,
} satisfies CanvasFrame;
