import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { BreadcrumbExamples } from "./navigation/breadcrumb";
import { ColumnFileBrowserExamples } from "./navigation/column-file-browser";
import { HeaderExamples } from "./navigation/header";
import { LinkedResourcesExamples } from "./navigation/linked-resources";
import { ProjectNavigationExamples } from "./navigation/project-navigation";
import { SidenavExamples } from "./navigation/sidenav";
import { WindowTabsExamples } from "./navigation/window-tabs";
import { WindowTitleBarExamples } from "./navigation/window-title-bar";

export default {
  title: "Design system/Gallery/Navigation",
  description: "Breadcrumbs, headers, sidebars, window tabs, and title bars.",
} satisfies CanvasMeta;

export const Breadcrumb = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={BreadcrumbExamples} />,
} satisfies CanvasFrame;

export const ColumnFileBrowser = {
  render: () => <Gallery title="Column file browser" example={ColumnFileBrowserExamples} />,
} satisfies CanvasFrame;

export const Header = {
  render: () => <Gallery title="Header" example={HeaderExamples} />,
} satisfies CanvasFrame;

export const Sidebar = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={SidenavExamples} />,
} satisfies CanvasFrame;

export const WindowTabs = {
  description:
    "Native window title-bar tabs. The host owns selection, close behavior, and optional reordering. Drag a tab to the shared insertion line; the preview stays inside the strip and releasing outside cancels the move. Long labels ellipsize at the shared tab limit; crowded tabs shrink before scrolling. Focus a tab and use Alt+ArrowLeft or Alt+ArrowRight to reorder, or press Space, arrow keys, then Space to drop or Escape to cancel. Reordering keeps the selected tab. Native controls occupy the reserved area; stories do not draw them. The desktop host sets data-window-full-screen on the document in macOS full screen to release that space.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={WindowTabsExamples} />,
} satisfies CanvasFrame;

export const WindowTitleBar = {
  description:
    "Place project tabs and their open-project button in children. Use actions for trailing panel controls. The title bar reserves native control bounds and adds a subtle separator before Windows and Linux controls. Empty actions collapse. macOS full screen releases the leading control reservation. Open menus and popovers pause window dragging so title-bar clicks can dismiss them.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={WindowTitleBarExamples} />,
} satisfies CanvasFrame;

export const LinkedResources = {
  render: () => <Gallery title="Linked resources" example={LinkedResourcesExamples} />,
} satisfies CanvasFrame;

export const ProjectNavigation = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ProjectNavigationExamples} />,
} satisfies CanvasFrame;
