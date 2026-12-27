export { ClientErrorContext } from "../client-error-context";
export type { WorkbenchPanelRenderInput } from "../model";
export { WorkbenchDataTableView } from "../renderers/data-table/lazy-data-table-view";
export type {
  ReactAttributeDescriptor,
  ReactAttributesSource,
  ReactBoardColumnConfig,
  ReactKanbanRendererContribution,
  ReactResourceContextAction,
} from "../renderers/kanban/kanban-presentation";
export { createLazyPanel } from "../renderers/lazy-panel";
export type { PreferenceParamEntry } from "../renderers/settings/preference-schema-to-params";
export { paramValueToPreference, preferenceSchemaToParams } from "../renderers/settings/preference-schema-to-params";
export type { WorkbenchPreferencesFormProps } from "../renderers/settings/preferences-form";
export { WorkbenchPreferencesForm } from "../renderers/settings/preferences-form";
export type { TreeActionParamsRequest } from "../renderers/tree/tree-actions";
export { createTreeContextMenuItems } from "../renderers/tree/tree-actions";
export { WorkbenchTreeView } from "../renderers/tree/tree-view";
export { useWorkbenchReadNotice } from "../renderers/use-workbench-read-notice";
export { WorkbenchConnectionProvider } from "../renderers/workbench-connection-provider";
export { WorkbenchBreadcrumbView } from "../shell/breadcrumb/breadcrumb-view";
export type { CommandOptionState, ExecuteOptionCommand } from "../shell/command-palette/command-option-resolver";
export { CommandOptionStatus } from "../shell/command-palette/command-option-status";
export { WorkbenchCommandPalette } from "../shell/command-palette/command-palette";
export type {
  CommandFilesParamValue,
  CommandParamEntry,
  CommandParamValue,
} from "../shell/command-palette/command-palette-params";
export {
  buildCommandParamInitialValues,
  createCommandFilesParamValue,
  isCommandFilesParamValue,
  listCommandParamEntries,
  normalizeCommandParamValues,
} from "../shell/command-palette/command-palette-params";
export { commandParamName, readCommandParamValue } from "../shell/command-palette/command-param-descriptors";
export { CommandParamField } from "../shell/command-palette/command-param-field";
export type {
  CommandParamFieldProps,
  CommandParamFieldRenderer,
} from "../shell/command-palette/command-params-dialog";
export { useCommandOptions } from "../shell/command-palette/use-command-options";
export { WorkbenchFocusRegion } from "../shell/focus/focus-region";
export { WorkbenchAppHeaderSlot } from "../shell/header/app-header-slot";
export { WorkbenchHeaderActions } from "../shell/header/header-actions";
export { useSingleHeader } from "../shell/header/use-single-header";
export { WorkbenchKeyboardShortcutsPanel } from "../shell/keybindings/keyboard-shortcuts-panel";
export { WorkbenchShortcutKeys } from "../shell/keybindings/shortcut-keys";
export { useShortcutCatalog } from "../shell/keybindings/use-shortcut-catalog";
export { useWebviewKeyboardShortcuts } from "../shell/keybindings/use-webview-keyboard-shortcuts";
export type { WorkbenchHotkeyRegistration } from "../shell/keybindings/workbench-keybinding-dispatcher";
export {
  createWorkbenchHotkeyRegistrations,
  normalizeWorkbenchKeybinding,
  WorkbenchKeybindingDispatcher,
} from "../shell/keybindings/workbench-keybinding-dispatcher";
export type { WorkbenchMenuItem } from "../shell/menus/menu-items";
export { listWorkbenchMenuItems } from "../shell/menus/menu-items";
export {
  createWorkbenchResourceActions,
  useWorkbenchResourceActionResolver,
} from "../shell/menus/resource-actions";
export { WorkbenchNotificationHost } from "../shell/notifications/notification-host";
export { WorkbenchRegion } from "../shell/region/region";
export { WorkbenchRegionTabs } from "../shell/region/region-tabs";
export { WorkbenchTabWindowContext } from "../shell/region/tab-window-context";
export { WorkbenchWidgetHost } from "../shell/region/widget-host";
export { useWebviewObservation } from "../shell/resource-changes/webview-observation";
export { RelatedResources } from "../shell/resource-links/related-resources";
export type { WorkbenchResourceLinksOptions } from "../shell/resource-links/resource-links-module";
export {
  createWorkbenchResourceLinksModule,
  resourceLinksCommandId,
} from "../shell/resource-links/resource-links-module";
export type {
  ResourceLinkCandidate,
  ResourceLinkChange,
  ResourceLinksService,
} from "../shell/resource-links/resource-links-types";
export type { WorkbenchSettingsModuleOptions } from "../shell/settings/settings-module";
export {
  createWorkbenchSettingsModule,
  WORKBENCH_SETTINGS_NAV_WIDGET_ID,
  WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
  WORKBENCH_SETTINGS_PANEL_WIDGET_ID,
  WORKBENCH_SETTINGS_WIDGET_ID,
} from "../shell/settings/settings-module";
export {
  type SettingsCredentialFieldsProps,
  SettingsHeaderContent,
  useSettingsChanges,
} from "../shell/settings/settings-page-context";
export { WorkbenchIcon } from "../shell/shared/icon";
export { useWorkbenchStore } from "../shell/shared/use-workbench-store";
export { WorkbenchAttachedSidePanel, WorkbenchFloatingSidePanel } from "../shell/side-panel/side-panel";
export { WorkflowStatusSettings } from "../shell/statuses/workflow-status-settings";
export {
  createWorkbenchTerminalModule,
  openWorkbenchTerminal,
  WORKBENCH_TERMINAL_OPEN_COMMAND_ID,
  WORKBENCH_TERMINAL_PANEL_SIZE,
  WORKBENCH_TERMINAL_WIDGET_ID,
} from "../shell/terminal/terminal-module";
export { createControllerTerminalBridge, WorkbenchTerminalPanel } from "../shell/terminal/workbench-terminal-panel";
export { useWorkbenchThemePreferences } from "../shell/theme/use-workbench-theme-preferences";
export { WorkbenchThemeProvider } from "../shell/theme/workbench-theme-provider";
export { WorkbenchThemeScope } from "../shell/theme/workbench-theme-scope";
export { FullscreenControls as WorkbenchFullscreenToggle } from "../shell/workbench/fullscreen-controls";
export type { WorkbenchOverlayWidgetConfig } from "../shell/workbench/overlay-layer";
export { WorkbenchOverlayLayer } from "../shell/workbench/overlay-layer";
export { Workbench } from "../shell/workbench/workbench";
export {
  disposeWorkbenchModuleHostRegistrations,
  syncWorkbenchModuleHostRegistrations,
  WorkbenchModuleHost,
  type WorkbenchModuleHostProps,
  type WorkbenchModuleHostRegistration,
} from "../shell/workbench/workbench-module-host";
export { WorkbenchPanelToggles } from "../shell/workbench/workbench-panel-toggles";
