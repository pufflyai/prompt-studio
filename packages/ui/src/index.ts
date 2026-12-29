export { ChakraProvider } from "@chakra-ui/react";
// Feature modules (light, reused). Heavy features live behind their own subpaths.
export type {
  ActivityActor,
  ActivityAvatarProps,
  ActivityCommentProps,
  ActivityComposerProps,
  ActivityEventProps,
  ActivityFeedProps,
  ActivityHeaderProps,
  ActivityReplyProps,
  ActivityResource,
  ActivityResourcesProps,
  ActivityRootProps,
  ActivityTimelineProps,
} from "@/components/activity";
export {
  Activity,
  ActivityAvatar,
  ActivityComment,
  ActivityComposer,
  ActivityEvent,
  ActivityFeed,
  ActivityHeader,
  ActivityReply,
  ActivityResources,
  ActivityRoot,
  ActivityTimeline,
} from "@/components/activity";
// Curated design-system groups (see components/<group>/index.ts).
export * from "@/components/command-palette";
export { ImageViewer, type ImageViewerImage, type ImageViewerProps } from "@/components/image-viewer/image-viewer";
export * from "@/components/layout";
export { ListRow } from "@/components/list-row/list-row";
export type {
  ListRowAction,
  ListRowActionContext,
  ListRowActionMenuItem,
  ListRowItem,
  ListRowNavigationIntent,
} from "@/components/list-row/list-row.types";
export type {
  NotificationCenterAction,
  NotificationCenterItem,
  NotificationCenterPriority,
  NotificationCenterProps,
  NotificationCenterStatus,
} from "@/components/notification-center";
export { NotificationCenter } from "@/components/notification-center";
export * from "@/components/overlays";
export * from "@/components/primitives";
export { LazyRichMessage } from "@/components/rich-text/lazy-rich-message";
export { Sidenav } from "@/components/sidenav/sidenav";
export { useSidenavStore } from "@/components/sidenav/sidenav.store";
export type { SidenavProps } from "@/components/sidenav/sidenav.types";
export { getTabVisibilityStore, useTabVisibilityStore } from "@/components/tab-strip/tab-visibility.store";
export type { TabVisibilityPlacement } from "@/components/tab-strip/tab-visibility-filter";
export { buildTabVisibilityMenuActions, filterVisibleTabs } from "@/components/tab-strip/tab-visibility-filter";
export { type WindowTab, WindowTabs, type WindowTabsProps } from "@/components/tab-strip/window-tabs";
export { WindowTitleBar, type WindowTitleBarProps } from "@/components/tab-strip/window-title-bar";
export type {
  SaveTagSettingsInput,
  TagEditorAction,
  TagEditorHeadingProps,
  TagEditorProps,
  TagEditorSaveBarProps,
  TagEditorValue,
  TagSettingsPanelProps,
} from "@/components/tag-editor";
export { TagEditor, TagEditorHeading, TagEditorSaveBar, TagSettingsPanel } from "@/components/tag-editor";
export { TreeList } from "@/components/tree-list/tree-list";
export type {
  TreeListAction,
  TreeListActionContext,
  TreeListActionMenuItem,
  TreeListInlineInput,
  TreeListLinkComponent,
  TreeListNavigateEvent,
  TreeListNavigationIntent,
  TreeListNode,
  TreeListSection,
} from "@/components/tree-list/tree-list.types";
export { TreeListDragProvider } from "@/components/tree-list/tree-list-drag-provider";
export type { TreeListGroup } from "@/components/tree-list/tree-list-order.store";
export { getTreeListOrderStore, useTreeListOrderStore } from "@/components/tree-list/tree-list-order.store";
export { applyTreeListOrder } from "@/components/tree-list/tree-list-order-filter";
export type { TreeListPagination } from "@/components/tree-list/tree-list-page-boundary";
export type { TreeListMove, TreeListMoveEndpoint, TreeListMovePolicy } from "@/components/tree-list/tree-list-reorder";
export { useTreeListRowVisibility } from "@/components/tree-list/tree-list-reveal";
export type { VisibilityOverride } from "@/components/tree-list/tree-list-visibility.store";
export {
  getTreeListVisibilityStore,
  useTreeListVisibilityStore,
} from "@/components/tree-list/tree-list-visibility.store";
export type { TreeVisibilityItem, TreeVisibilityMenuItems } from "@/components/tree-list/tree-list-visibility-filter";
export {
  buildTreeVisibilityMenuActions,
  filterVisibleNodes,
  filterVisibleSections,
  listTreeVisibilityItems,
  resolveVisibility,
} from "@/components/tree-list/tree-list-visibility-filter";
export { TreeRowTags, type TreeRowTagsProps } from "@/components/tree-list/tree-row-tags";
// Theme + utils.
export type { MonacoThemeData, VsCodeColorTheme } from "@/theme";
export { createMonacoThemeFromVsCodeTheme, createThemePreferenceFromVsCodeTheme, psTheme } from "@/theme";
export { floatingPanelGeometry } from "@/theme/primitives/floating-panel";
export {
  applyFileIconThemePreference,
  defaultFileIconThemePreferences,
  type FileIconThemeFont,
  type FileIconThemePreferenceOption,
  isFileIconThemePreference,
  resolveFileIconGlyph,
} from "@/utils/apply-file-icon-theme-preference";
export {
  applyThemePreference,
  defaultThemePreferences,
  getThemePreferenceClassName,
  getThemePreferenceClassNames,
  getThemePreferenceMode,
  isThemePreference,
  type ThemePreference,
  type ThemePreferenceMode,
  type ThemePreferenceOption,
  type ThemePreferenceTokens,
} from "@/utils/apply-theme-preference";
export {
  FileIconThemePreferenceProvider,
  FileIconThemePreferenceSurface,
  useFileIconThemePreference,
} from "@/utils/file-icon-theme-preference";
export { getFileTypeIcon } from "@/utils/get-file-type-icon";
export { type HostStorage, HostStorageProvider, useHostStorage } from "@/utils/host-storage";
export { installPrismGlobal } from "@/utils/prism";
export { resolveFileIconElement } from "@/utils/resolve-file-icon-element";
export { resolveIconComponent } from "@/utils/resolve-icon-component";
export {
  getInitialThemePreference,
  ThemePreferenceProvider,
  type ThemePreferenceStorage,
  ThemePreferenceSurface,
  useThemePreference,
} from "@/utils/theme-preference";
export { type CollectionBarSlots, CollectionBarSlotsContext } from "./components/collection-view/collection-view-bar";
export { UnresolvedSubmission, UnresolvedSubmissionError } from "./components/primitives/unresolved-submission";
export { markdownLiteralRanges } from "./components/rich-text/shared/markdown-ast";
export {
  type ReferencePick,
  type ReferenceSearch,
  ReferenceSearchContext,
  type ReferenceSuggestion,
} from "./components/rich-text/shared/reference-context";
export {
  type SettingsControlProps,
  SettingsField,
  SettingsGroup,
  type SettingsGroupProps,
  SettingsList,
  type SettingsListField,
  type SettingsListGroup,
  type SettingsListProps,
  SettingsRow,
  type SettingsRowProps,
} from "./components/settings/settings-list";
export { SettingsContentSkeleton, SettingsNavigationSkeleton } from "./components/settings/settings-loading";
export {
  SettingsActions,
  type SettingsChanges,
  SettingsPage,
  type SettingsPageProps,
} from "./components/settings/settings-page";
export { ActionLayout, useBarBorder, ViewComposition, ViewLayout } from "./components/view-layout";
export { HostStorageScope } from "./utils/host-storage";
export { ScopedDialog, ScopedMenu, ScopedPopover, ScopedTooltip, useScopedMenu } from "./utils/scoped-overlays";
export { TooltipPanel } from "./utils/scoped-tooltip";
export { Portal, UiScopeActivity, UiScopeProvider, UiScopeRoot, useUiScope } from "./utils/ui-scope";
