export type {
  ChatRendererStreamEvent,
  HistoryProjection,
  HistoryRecoveryInput,
  HistoryRecoveryResult,
  ToolResultSummary,
} from "pstdio-api-contracts";
export { chatRendererStreamFrames } from "pstdio-api-contracts";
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
} from "pstdio-api-contracts/collections";
export type * from "pstdio-api-contracts/extension-kernel";
export type {
  CommitPayload,
  ConflictPayload,
  MergePayload,
  RebasePayload,
  SessionLifecyclePayload,
  WorkspaceProvisionPayload,
  WorkspaceType,
  WorktreeRemovedPayload,
} from "pstdio-api-contracts/extension-kernel";
export {
  accountEvents,
  applyEditingChanges,
  DEFAULT_COLLECTION_PAGE_SIZE,
  DEFAULT_DATA_TABLE_SETTINGS,
  defineSlot,
  diffEditingState,
  dockedWorkbenchRegions,
  EXTENSION_API_VERSION,
  editorSlots,
  extensionPanelRegions,
  gitEvents,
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
  projectSlots,
  rebaseEditingChanges,
  resourceEvents,
  sessionBrowser,
  sessionBrowserId,
  sessionEvents,
  sessionSlots,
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
  workspaceSlots,
  worktreeEvents,
} from "pstdio-api-contracts/extension-kernel";
export { deriveMarkdownTitle, resolveSelectedValues } from "pstdio-sync-contracts";
export { SDK_VERSION } from "../version";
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
  definePage,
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
  defineView,
  defineViewMenu,
  defineWorkspaceType,
  resourceMenuSlotRef,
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
export { defineTextSource } from "./define-text-source";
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
export { resourceKey } from "./resource-key";
export { applySessionMessagePatch, type SessionMessagePatch } from "./session-message-patch";
export {
  createTerminalSessionBridge,
  type TerminalSessionAdapter,
  type TerminalSessionBridge,
  type TerminalSessionExit,
} from "./terminal-session-bridge";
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

export type { EditorSelectionContext, StatusBarContext, WebviewHostProps } from "pstdio-api-contracts/extension-kernel";
export { homePages, workspaceCommands, workspacePages, workspaceViews } from "pstdio-api-contracts/extension-kernel";
export type {
  PerformanceCapture,
  PerformanceCaptureSample,
  PerformanceMonitoringState,
  PerformanceProcessSample,
  PerformanceRecordingExport,
  PerformanceResponseSample,
  PerformanceRuntimeReading,
  PerformanceSnapshot,
} from "pstdio-api-contracts/performance-diagnostics";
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
  CreateNotificationInput,
  ListNotificationsQuery,
  ListNotificationsResponse,
  Notification,
  NotificationAction,
  NotificationActorType,
  NotificationKind,
  NotificationOrigin,
  NotificationPriority,
  NotificationStatus,
  UpdateNotificationInput,
} from "./resource-compat";
export type { SavedViewBoard, SavedViewDraft, SavedViewsApi, SavedViewsOptions } from "./saved-views";
export { SavedViewError, savedViewPurpose, savedViewSettingsId, savedViewsKind, views } from "./saved-views";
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
export type { WebviewPageClient } from "./webview-page-client";
export type { WebviewPerformanceClient } from "./webview-performance-client";
export { createWebviewQueryClient, type WebviewQueryDescriptor } from "./webview-query";
export type { WebviewServiceQuery } from "./webview-service-query";
export type { CommandStream, CommandStreamOptions, WebviewStreamsClient } from "./webview-streams";
