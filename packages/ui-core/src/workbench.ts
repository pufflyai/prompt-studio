export {
  DiffBrowser,
  type DiffBrowserFile,
  type DiffBrowserProps,
  type FileChange,
} from "./recipes/file-browser/diff-browser";
export { FileEditor } from "./recipes/file-browser/file-editor";
export type { FileBrowserEntry } from "./recipes/file-browser/file-entry";
export { relocateFilePath } from "./recipes/file-browser/file-path";
export { FileBrowserLayout, FileBrowserTree } from "./recipes/file-browser/file-tree";
export { type WorkbenchAction, WorkbenchActionBar } from "./recipes/workbench/action-bar";
export { WorkbenchDialog } from "./recipes/workbench/dialog";
export type { WorkbenchDock } from "./recipes/workbench/dock-layout";
export type { DockPosition, WorkbenchRegionId } from "./recipes/workbench/docking";
export { IdeaCarousel, WorkbenchHome, WorkbenchShortcuts } from "./recipes/workbench/home";
export { WorkbenchLiveView, WorkbenchViewOutlet, WorkbenchViews } from "./recipes/workbench/live-view";
export { useWorkbenchDockPositions, type WorkbenchMode, type WorkbenchRegionSettings } from "./recipes/workbench/mode";
export { WorkbenchNavigation } from "./recipes/workbench/navigation";
export { Panel, type PanelProps } from "./recipes/workbench/panel";
export { WorkbenchSettingsDialog } from "./recipes/workbench/settings-dialog";
export { useStackedWorkbench, WorkbenchSectionSplit } from "./recipes/workbench/split";
export { type StatusWidgetEntry, StatusWidgetStrip } from "./recipes/workbench/status-widget-strip";
export {
  type PageHistory,
  ToolbarSpacer,
  WorkbenchBody,
  WorkbenchDocument,
  WorkbenchFooter,
  WorkbenchIconButton,
  WorkbenchLog,
  WorkbenchPageContent,
  WorkbenchPageHeader,
  WorkbenchScroll,
  WorkbenchScrollPanel,
  WorkbenchStatusBar,
  WorkbenchToolbar,
  WorkbenchViewport,
} from "./recipes/workbench/surfaces";
export {
  type WorkbenchTabDestination,
  type WorkbenchTabRegion,
  workbenchTabDestination,
} from "./recipes/workbench/tab-destination";
export { WorkbenchViewTabs } from "./recipes/workbench/view-tabs";
export { Workbench, type WorkbenchProps } from "./recipes/workbench/workbench";
