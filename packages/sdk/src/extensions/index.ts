export type {
  ChatRendererStreamEvent,
  HistoryProjection,
  HistoryRecoveryInput,
  HistoryRecoveryResult,
  ToolResultSummary,
} from "pst-api-contracts";
export { chatRendererStreamFrames } from "pst-api-contracts";
export {
  createToolOutputBuffer,
  HistoryConflict,
  historyMessageKey,
  historyValueKey,
  mergeHistoryMetadata,
  normalizeMessageResults,
  normalizeToolResult,
  projectToolResultRecovery,
  publishConversationChanges,
  reconcileMessageHistory,
  splitHistoryTurns,
  submittedPrompt,
  TOOL_RESULT_LIMIT_BYTES,
  toolOutputFingerprint,
  toolResultBytes,
} from "pst-api-contracts/collections";
export type * from "pst-api-contracts/extension-kernel";
export type {
  CommitPayload,
  ConflictPayload,
  MergePayload,
  RebasePayload,
  SessionLifecyclePayload,
  WorkspaceProvisionPayload,
  WorkspaceType,
  WorktreeRemovedPayload,
} from "pst-api-contracts/extension-kernel";
export {
  accountEvents,
  applyEditingChanges,
  DEFAULT_COLLECTION_PAGE_SIZE,
  DEFAULT_DATA_TABLE_SETTINGS,
  diffEditingState,
  dockedWorkbenchRegions,
  EXTENSION_API_VERSION,
  editorSlots,
  extensionPanelRegions,
  gitEvents,
  isActionLayout,
  isFileSourcePosition,
  isLocalizedString,
  isNavigationTarget,
  isStorageLimitError,
  isValidLocalContributionId,
  type Localizable,
  type LocalizedString,
  l10n,
  localContributionIdGrammar,
  localContributionIdPattern,
  MAX_COLLECTION_PAGE_SIZE,
  normalizeBooleanViewRule,
  packageAsset,
  pagePlaceholderView,
  projectEvents,
  rebaseEditingChanges,
  resourceEvents,
  sessionBrowser,
  sessionBrowserId,
  sessionEvents,
  sessionStatusPresentation,
  storageLimits,
  VIEW_FILTER_CONDITIONS,
  viewDataEvents,
  workbenchCommands,
  workbenchModeDefinitions,
  workbenchModes,
  workbenchPageDefinitions,
  workbenchPages,
  workbenchPanelDefinitions,
  workbenchPanels,
  workbenchResourceKindDefinitions,
  workbenchResourceKinds,
  workbenchSlots,
  workspaceEvents,
  worktreeEvents,
} from "pst-api-contracts/extension-kernel";
export { deriveMarkdownTitle, resolveSelectedValues } from "pst-sync-contracts";
export { SDK_VERSION } from "../version";
export { createAcpHarness } from "./acp/client";
export { collectionTableQuery, collectionViewQuery } from "./collection-view";
export { CommandOutcomeError, type CommandResponse, getCommandValue, unwrapCommandOutcome } from "./command-outcome";
export { commandRefId, contributionRefId } from "./contribution-reference";
export { defineCommand, defineHook, defineMiddleware, streamOf } from "./define-command";
export {
  defineActivityItem,
  defineArtifactMount,
  defineCommandPaletteResource,
  defineConnection,
  defineFileIconTheme,
  defineHarness,
  defineKeybinding,
  defineMode,
  defineNavigationItem,
  defineNavigationTree,
  definePlacement,
  defineResourceHierarchyProvider,
  defineResourceKind,
  defineSchedule,
  defineSettingsPanel,
  defineSettingsSection,
  defineSkill,
  defineStatusBarItem,
  defineTemplate,
  defineTemplateType,
  defineTheme,
  defineWorkspaceType,
} from "./define-contribution";
export { defineExtension } from "./define-extension";
export {
  defineExtensionView,
  type ExtensionViewModule,
  type ExtensionViewRender,
  type ExtensionViewRenderContext,
  type GuestHost,
  type PropsStore,
  type WebviewFilesClient,
} from "./define-extension-view";
export { definePage, type PageDefinition } from "./define-page";
export { defineTextSource } from "./define-text-source";
export {
  type ComposedViewBody,
  type DefinedView,
  defineView,
  type ViewDefinition,
  type ViewLayout,
} from "./define-view";
export { resolveEventReferenceId } from "./event-reference";
export { chooseHarnessAuthentication } from "./harness-authentication";
export {
  installWebviewKeyboardRelay,
  type WebviewKeyboardRelayHost,
  webviewKeyboardRelayDocument,
} from "./keyboard-relay";
export { defaultPageResourceCodec } from "./page-resource-codec";
export {
  isWorkbenchProjectUrl,
  type PageUrlDefinition,
  type ParsedWorkbenchPageUrl,
  parsePageUrl,
  parseWorkbenchPageUrl,
  serializePageUrl,
  serializeWorkbenchPageUrl,
} from "./page-url";
export { params } from "./params";
export { type QualifiedRef, qualifyRef } from "./qualify-ref";
export { artifactChanged, commandEvent, commandRef, contractRef, contractRefId, eventRef } from "./refs";
export { requireResourceAccess } from "./resource-access";
export { extendResourceKind, type ResourceKindExtension } from "./resource-actions";
export { resourceKey } from "./resource-key";
export { openResourceLive } from "./resource-live";
export { applySessionMessagePatch, type SessionMessagePatch } from "./session-message-patch";
export type { WebviewAccountClient } from "./webview-account-client";
export { type ArtifactMountKey, artifactMountId, artifactsRead, commandsDiscover } from "./webview-capabilities";
export {
  createWebviewClient,
  type WebviewArtifactsClient,
  type WebviewClient,
  type WebviewClientOptions,
  type WebviewCommandsClient,
  type WebviewContractsClient,
  type WebviewSettingsClient,
} from "./webview-client";
export type {
  EditingCommandOptions,
  EditingCommandSessionOptions,
  EditingSessionOptions,
  EditingSnapshot,
  WebviewCommandEditingSession,
  WebviewEditingClient,
  WebviewEditingSession,
} from "./webview-editing";
export { EXTENSION_EVENTS_SCOPE, type WebviewEventsClient, type WebviewExtensionEvent } from "./webview-events";
export { registerWebviewResourceAction } from "./webview-resource-action";
export { matchesResourceWhen } from "./when";
export const projectPrefix = () => ({ $prefix: "project" as const });

export type { EditorSelectionContext, StatusBarContext, WebviewHostProps } from "pst-api-contracts/extension-kernel";
export { homePages, workspaceCommands, workspacePages, workspaceViews } from "pst-api-contracts/extension-kernel";
export type {
  PerformanceCapture,
  PerformanceCaptureSample,
  PerformanceMonitoringState,
  PerformanceProcessSample,
  PerformanceRecordingExport,
  PerformanceResponseSample,
  PerformanceRuntimeReading,
  PerformanceSnapshot,
} from "pst-api-contracts/performance-diagnostics";
export {
  ALWAYS_AVAILABLE_WEBVIEW_CAPABILITIES,
  mergeOrderedHistory,
  normalizePageParams,
  qualifyNavigationTarget,
  resolveDataTableComparableValue,
  resolveDataTableFieldKind,
  resolvePageParams,
  validatePageParamDefinitions,
  WEBVIEW_DECLARABLE_CAPABILITIES,
  WEBVIEW_HOST_CAPABILITIES,
  WEBVIEW_HOST_CAPABILITY_VERSION,
  WEBVIEW_SCOPED_DECLARABLE_CAPABILITIES,
} from "./host-compat";
export { matchesQueryDependency, type QueryChangeEnvelope, type QueryDependency } from "./query-dependency";
export type {
  AssetReference,
  AssetTransfer,
} from "./resource-compat";
export type { ScopedQueryClient } from "./scoped-query";
export {
  createScopedQueryClient,
  isScopedQueryCancellation,
  type QueryScope,
  type ScopedQuery,
  type ScopedQueryDescriptor,
  type ScopedQuerySnapshot,
  scopedQueryKey,
} from "./scoped-query";
export { createTextEditingClient } from "./text-editing-client";
export type * from "./text-editing-types";
export { isWebviewCapabilityError, type WebviewCapabilityError } from "./webview-capability-error";
export type { WebviewCommandQuery, WebviewCommandQueryOptions } from "./webview-command-query";
export type { WebviewControlsClient, WebviewLiveControls } from "./webview-controls-client";
export type { WebviewPageClient } from "./webview-page-client";
export type { WebviewPerformanceClient } from "./webview-performance-client";
export { createWebviewQueryClient, type WebviewQueryDescriptor } from "./webview-query";
export type { WebviewServiceQuery } from "./webview-service-query";
export type { CommandStream, CommandStreamOptions, WebviewStreamsClient } from "./webview-streams";
