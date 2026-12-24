/**
 * Contracts shared between the extension host runtime and extensions.
 *
 * This module is the canonical home for the extension kernel: context/host API
 * types, command/event refs, kernel slots and events, localization markers,
 * workbench targets, and package asset descriptors. @pstdio/sdk re-exports this
 * surface for extension authors; host packages (pst-api, pst-extensions)
 * consume it directly.
 */

// The storage layer owns the limits; extensions read them through the SDK.
export { isStorageLimitError, type StorageLimitError, storageLimits } from "pst-sync-contracts";
export { parseExtensionApiDeclaration, supportsExtensionApiVersion } from "./api-versions";
export { normalizeBooleanViewRule } from "./boolean-view-filter";
export {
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
} from "./builtin-refs";
export {
  isValidLocalContributionId,
  localContributionIdGrammar,
  localContributionIdPattern,
} from "./contribution-id";
export { dataTableImageText, readDataTableImageValue } from "./data-table-image-values";
export { resolveDataTableComparableValue, resolveDataTableFieldKind } from "./data-table-values";
export { deviceFileInputSchema } from "./device-file";
export { applyEditingChanges, diffEditingState, rebaseEditingChanges } from "./editing-state";
export * from "./event-reference";
export { homePages } from "./home-refs";
export type {
  CommitPayload,
  ConflictPayload,
  EditorSelectionContext,
  MergePayload,
  RebasePayload,
  SessionLifecyclePayload,
  WorkspaceProvisionPayload,
  WorkspaceType,
  WorktreeRemovedPayload,
} from "./kernel-slots";
export {
  accountEvents,
  editorSlots,
  gitEvents,
  projectEvents,
  projectSlots,
  resourceEvents,
  sessionEvents,
  sessionSlots,
  viewDataEvents,
  workspaceEvents,
  workspaceSlots,
  worktreeEvents,
} from "./kernel-slots";
export { isLocalizedString, type Localizable, type LocalizedString, l10n } from "./l10n";
export { isNavigationTarget, qualifyNavigationTarget } from "./navigation";
export { isNavigationHref, isPromptStudioHref } from "./navigation-href";
export { packageAsset } from "./package-asset";
export {
  normalizePageParams,
  pageParamsQuery,
  parsePageParams,
  resolvePageParams,
  validatePageParamDefinitions,
} from "./page-params";
export { pagePlaceholderView } from "./page-placeholder";
export * from "./page-resource-codec";
export * from "./page-url";
export { type QueryDependency, queryChangeEnvelopeSchema } from "./query-change";
export { commandRef, contractRef, contractRefId, eventRef } from "./refs";
export { resourceKey } from "./resource-key";
export { type ResourceLinkSource, resourceLinkFallback, resourceLinkTarget } from "./resource-link-target";
export { serializeCommandError } from "./serialize-error";
export { sessionBrowser, sessionBrowserId } from "./session-browser-refs";
export { sessionStatusPresentation } from "./session-status-presentation";
export { defineSlot } from "./slots";
export { isFileSourcePosition } from "./source-position";
export type * from "./types";
export { DEFAULT_COLLECTION_PAGE_SIZE, MAX_COLLECTION_PAGE_SIZE } from "./types/collection-page";
export { VIEW_FILTER_CONDITIONS } from "./types/collection-view";
export { dockedWorkbenchRegions, extensionPanelRegions } from "./types/composition";
export { DEFAULT_DATA_TABLE_SETTINGS } from "./types/data-table-renderer";
export { EXTENSION_API_VERSION } from "./types/extension";
export type * from "./types/text-editing";
export {
  ALWAYS_AVAILABLE_WEBVIEW_CAPABILITIES,
  WEBVIEW_DECLARABLE_CAPABILITIES,
  WEBVIEW_HOST_CAPABILITIES,
  WEBVIEW_HOST_CAPABILITY_VERSION,
  WEBVIEW_SCOPED_DECLARABLE_CAPABILITIES,
} from "./types/webview-capabilities";
export type * from "./types/webview-service-query";
export {
  actionParts,
  isActionLayout,
  isViewPresentation,
  type NativeViewKind,
  type ViewNode,
  type ViewPresentation,
  viewParts,
} from "./view-presentation";
export { artifactMountId, EXTENSION_EVENTS_SCOPE, RESOURCE_ACTIONS_EVENTS_SCOPE } from "./webview-protocol";
export { workspaceCommands, workspacePages, workspaceViews } from "./workspace-refs";
