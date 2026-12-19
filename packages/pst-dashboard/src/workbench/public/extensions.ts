export type {
  BridgeWebviewConfig,
  BridgeWebviewRenderContext,
  CreateBridgeWebviewHostAdapters,
  CreateBridgeWebviewProps,
  CreateBridgeWebviewTheme,
} from "../extension-host/bridge/bridge-webview-renderer";
export {
  getBridgeWebviewHostEventPublisher,
  reconcileBridgeWebviewHostEventPublishers,
  renderBridgeWebviewFrame,
} from "../extension-host/bridge/bridge-webview-renderer";
export { WebviewErrorContext } from "../extension-host/bridge/client-error-context";
export type {
  ExtensionWebviewFilesAdapter,
  ExtensionWebviewHostAdapters,
  ExtensionWebviewNotificationsAdapter,
  ExtensionWebviewPreferencesAdapter,
  ExtensionWebviewSettingsAdapter,
} from "../extension-host/bridge/extension-webview-host-adapters";
export { createExtensionWebviewHostCapabilities } from "../extension-host/bridge/extension-webview-host-capabilities";
export { createTerminalSessionCapability } from "../extension-host/bridge/terminal-session-capability";
export { useBridgeWebviewFrame } from "../extension-host/bridge/use-bridge-webview-frame";
export { useStatusBarContext } from "../extension-host/bridge/use-status-bar-context";
export {
  captureWebviewPresentation,
  isWebviewViewerPresented,
  type WebviewFrameVisibility,
  waitForWebviewViewer,
} from "../extension-host/bridge/wait-for-webview-viewer";
export { WebviewHostCapabilityError } from "../extension-host/bridge/webview-capability-params";
export type {
  ExtensionWebviewArtifactCapabilities,
  ExtensionWebviewFileCapabilities,
} from "../extension-host/bridge/webview-command-capabilities";
export {
  isWorkbenchWebviewReadCommand,
  runWorkbenchWebviewCommandOperation,
} from "../extension-host/bridge/webview-command-operations";
export { createWebviewCommandQueryAdapter } from "../extension-host/bridge/webview-command-queries";
export { withFrameSignal } from "../extension-host/bridge/webview-command-streams";
export {
  createWorkbenchWebviewHostAdapters,
  createWorkbenchWebviewHostCapabilities,
} from "../extension-host/bridge/webview-host-capabilities";
export { resolveWebviewPageProps } from "../extension-host/bridge/webview-page-props";
export { createWebviewServiceQueryAdapter } from "../extension-host/bridge/webview-service-queries";
export { createWorkbenchExtensionChatRendererOwners } from "../extension-host/contributions/chat-renderer-contributions";
export { registerWorkbenchExtensionCommandPaletteResources } from "../extension-host/contributions/command-palette-resource-contributions";
export {
  registerWorkbenchExtensionControlsRenderers,
  type WorkbenchExtensionControlsAdapter,
} from "../extension-host/contributions/controls-renderer-contributions";
export {
  registerWorkbenchExtensionDataTableRenderers,
  type WorkbenchExtensionDataTableRendererAdapter,
} from "../extension-host/contributions/data-table-renderer-contributions";
export {
  buildWorkbenchExtensionCommandPaletteRegistrations,
  buildWorkbenchExtensionMenuRegistrations,
  emptyWorkbenchExtensionMetadata,
  type WorkbenchExtensionCommandPaletteRegistration,
  type WorkbenchExtensionMenuRegistration,
  type WorkbenchExtensionMenuSlotConfig,
  type WorkbenchExtensionMenuWhenBuilder,
  type WorkbenchExtensionMetadata,
} from "../extension-host/contributions/extension-contributions";
export {
  fileRendererRefreshEnvelopeFromCommand,
  type RegisterWorkbenchExtensionFileRenderersInput,
  registerWorkbenchExtensionFileRenderers,
} from "../extension-host/contributions/file-renderer-contributions";
export type { WorkbenchExtensionKanbanRendererAdapter } from "../extension-host/contributions/kanban-renderer-adapter";
export { registerWorkbenchExtensionKanbanRenderers } from "../extension-host/contributions/kanban-renderer-contributions";
export { seedChatBrowserDraft } from "../extension-host/contributions/seed-chat-browser-draft";
export { createWorkbenchExtensionTerminalRendererOwners } from "../extension-host/contributions/terminal-renderer-contributions";
export {
  type RegisterWorkbenchExtensionTreeRenderersInput,
  registerWorkbenchExtensionTreeRenderers,
} from "../extension-host/contributions/tree-renderer-contributions";
export {
  type ToWorkbenchNavigationTargetInput,
  toWorkbenchNavigationTarget,
} from "../extension-host/host/extension-navigation-target";
export {
  createExtensionSlot,
  executeWorkbenchExtensionCommandResponse,
  type WorkbenchExtensionCommandContext,
} from "../extension-host/host/workbench-extension-command";
export {
  type RegisterWorkbenchExtensionContributionsInput,
  registerWorkbenchExtensionContributions,
} from "../extension-host/host/workbench-extension-host";
export type { WorkbenchExtensionHostMenuRegistration } from "../extension-host/host/workbench-extension-host-types";
export { toWorkbenchWhenExpression } from "../extension-host/host/workbench-extension-metadata-ref";
export {
  type RegisterWorkbenchExtensionRendererRefreshEventsInput,
  refreshOpenWorkbenchExtensionWebviews,
  refreshWorkbenchExtensionRenderer,
  registerWorkbenchExtensionRendererRefreshEvents,
  type WorkbenchExtensionRendererKind,
} from "../extension-host/host/workbench-extension-refresh";
export type { NativeChatHostProps, NativeChatHostServices } from "../renderers/chat/native-chat-host";
export { revealLatestReply } from "../renderers/chat/reveal-latest";
