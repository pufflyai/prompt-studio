import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { AuthoringExamples, ContentExamples } from "./composites";
import { ReviewActivityFeed } from "./composites/activity-feed";
import { CollectionActionBarExample } from "./composites/collection-action-bar-example";
import { ReleaseDataTable } from "./composites/data-table";
import { EditableViewsExample } from "./composites/editable-views";
import { KanbanRendererExample } from "./composites/kanban";
import { TagEditorExample } from "./composites/tag-editor";
import { TreeNavigationExamples } from "./composites/tree-navigation";
import { ControlsGallery, Gallery } from "./gallery-frame";

export default {
  title: "Foundation (UI Core)/Component gallery",
  description: "Foundation controls and separate frames for composed workflows.",
  fullscreen: true,
} satisfies CanvasMeta;

export const ComponentGallery = {
  name: "Component gallery",
  render: (_, { theme }) => <ControlsGallery theme={theme} />,
} satisfies CanvasFrame;

export const KanbanRenderer = {
  name: "Kanban renderer",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Kanban renderer">
      <KanbanRendererExample />
    </Gallery>
  ),
} satisfies CanvasFrame;

export const DataTable = {
  name: "Data table",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Data table">
      <ReleaseDataTable />
    </Gallery>
  ),
} satisfies CanvasFrame;

export const CollectionActions = {
  name: "Collection action bar",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Collection action bar">
      <CollectionActionBarExample />
    </Gallery>
  ),
} satisfies CanvasFrame;

export const EditableViews = {
  name: "Editable views",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Editable views">
      <EditableViewsExample />
    </Gallery>
  ),
} satisfies CanvasFrame;

export const TreeNavigation = {
  name: "Tree navigation",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Tree navigation">
      <TreeNavigationExamples />
    </Gallery>
  ),
} satisfies CanvasFrame;

export const ActivityFeed = {
  name: "Activity feed",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Activity feed">
      <ReviewActivityFeed />
    </Gallery>
  ),
} satisfies CanvasFrame;

export const ParameterAuthoring = {
  name: "Parameter authoring",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Parameter authoring">
      <AuthoringExamples />
    </Gallery>
  ),
} satisfies CanvasFrame;

export const TagEditor = {
  name: "Tag editor",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Tag editor">
      <TagEditorExample />
    </Gallery>
  ),
} satisfies CanvasFrame;

export const Content = {
  name: "Content",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Content">
      <ContentExamples theme={theme} />
    </Gallery>
  ),
} satisfies CanvasFrame;
