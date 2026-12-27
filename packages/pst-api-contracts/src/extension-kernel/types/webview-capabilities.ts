import type { ResourceLiveMessage, ResourceLiveResult } from "../../resource-live";
import type {
  WebviewAccountManageParams,
  WebviewAccountReadParams,
  WebviewAccountResult,
} from "./webview-account-params";

export type {
  WebviewAccountManageParams,
  WebviewAccountReadParams,
  WebviewAccountResult,
} from "./webview-account-params";

import type { WebviewPreferencesGetParams, WebviewPreferencesSetParams } from "./webview-preferences";

export type { WebviewPreferencesGetParams, WebviewPreferencesSetParams } from "./webview-preferences";

import type { AgentInfo, AgentModel, HarnessParamsInfo } from "../../agents";
import type {
  PerformanceControlRequest,
  PerformanceReadRequest,
  PerformanceReadResult,
} from "../../performance-control";
import type { ExtensionAccountApi } from "./account";
import type { CommandNotice, CommandOutcome } from "./commands";
import type { ExtensionBlobRef } from "./context";
import type { ControlValueMap } from "./control-declarations";
import type { JsonObject, JsonValue } from "./json";
import type { NavigationTarget } from "./navigation-target";
import type { PageLocation, PageParamValue } from "./pages";
import type { ResourceRef } from "./resources";
import type { ExtensionHarnessInput } from "./sessions";
import type { TextEditingRequest, TextEditingResult } from "./text-editing";
import type { WebviewCommandQueryRequest, WebviewCommandQuerySnapshot } from "./webview-command-query";
import type { WebviewEditingSessionParams, WebviewEditingSnapshot } from "./webview-editing";
import type { WebviewPreferenceQuery, WebviewServiceQueryRequest } from "./webview-service-query";

export type { ExtensionBlobRef } from "./context";

export const WEBVIEW_HOST_CAPABILITY_VERSION = 1;

// Capabilities a webview must declare in its manifest before the bridge will route them.
export const WEBVIEW_DECLARABLE_CAPABILITIES = [
  "clipboard.write",
  "commands.execute",
  "commands.query",
  "resources.live",
  "commands.stream",
  "controls.live",
  "editing.session",
  "editing.text",
  "harnesses.read",
  "resources.actions",
  "resources.changes.observed",
  "resources.actions.register",
  "navigation.open",
  "page.params.update",
  "placement.close",
  "placement.setUnsavedChanges",
  "notification.show",
  "preferences.get",
  "preferences.set",
  "extension.settings.all",
  "extension.settings.get",
  "extension.settings.set",
  "extension.settings.delete",
  "files.upload",
  "files.download",
  "files.save",
  "files.list",
  "files.delete",
  "account.read",
  "account.manage",
  "performance.read",
  "performance.control",
] as const;

// Capabilities that must be declared with a scope suffix (`name:scope`). Each
// declaration grants one scope; a bare declaration is invalid.
export const WEBVIEW_SCOPED_DECLARABLE_CAPABILITIES = ["artifacts.read", "commands.discover"] as const;

// Runtime plumbing the guest invokes on its own (e.g. keyboard forwarding). Enabled
// wherever the host implements them, with no manifest declaration required.
export const ALWAYS_AVAILABLE_WEBVIEW_CAPABILITIES = ["host.dispatchKeyboardEvent"] as const;

export const WEBVIEW_HOST_CAPABILITIES = [
  ...WEBVIEW_DECLARABLE_CAPABILITIES.filter((capability) => capability !== "clipboard.write"),
  ...WEBVIEW_SCOPED_DECLARABLE_CAPABILITIES,
] as const;

export type WebviewHostCapability = (typeof WEBVIEW_HOST_CAPABILITIES)[number];
export type WebviewDeclarableCapability = (typeof WEBVIEW_DECLARABLE_CAPABILITIES)[number];
export type WebviewScopedDeclarableCapability = (typeof WEBVIEW_SCOPED_DECLARABLE_CAPABILITIES)[number];
/** @deprecated Use bare capability names. Versions will be removed in 0.45. */
export type VersionedWebviewCapabilityDeclaration =
  `${WebviewDeclarableCapability}@${typeof WEBVIEW_HOST_CAPABILITY_VERSION}`;

export type WebviewCapabilityDeclaration =
  | WebviewDeclarableCapability
  | VersionedWebviewCapabilityDeclaration
  | `${WebviewScopedDeclarableCapability}:${string}`;

export interface WebviewCommandsExecuteParams {
  commandId: string;
  params?: JsonObject;
  workspaceId?: string;
  resource?: ResourceRef;
  metadata?: JsonObject;
}

export type WebviewCommandsStreamParams =
  | ({ operation: "start"; streamId: string } & WebviewCommandsExecuteParams)
  | { operation: "cancel"; streamId: string }
  | { operation: "ack"; streamId: string; bytes: number };

export type WebviewCommandStreamEvent =
  | { streamId: string; type: "data"; data: JsonValue }
  | { streamId: string; type: "end"; outcome: CommandOutcome };

export interface WebviewNavigationOpenParams {
  target: NavigationTarget;
}

/** @deprecated Use CommandNotice with type and message. */
export interface WebviewNotificationShowParams {
  level: "info" | "success" | "warning" | "error";
  title: string;
  message?: string;
}

/** Report whether the calling editor has edits that have not reached its own storage. */
export interface WebviewPlacementSetUnsavedChangesParams {
  unsaved: boolean;
}

export interface WebviewPageParamsUpdateParams {
  /** Merge overrides into the active page. Null resets a name to its declared default. */
  params: Readonly<Record<string, PageParamValue | null>>;
}

export interface WebviewExtensionSettingKeyParams {
  key: string;
}

export interface WebviewExtensionSettingSetParams extends WebviewExtensionSettingKeyParams {
  value: unknown;
}

export type WebviewFileScope = { type: "project" } | { type: "resource"; id: string } | { type: string; id?: string };

export interface WebviewFilesUploadParams {
  name: string;
  data: Uint8Array | ArrayBuffer;
  mimeType?: string;
  scope?: WebviewFileScope;
}

export interface WebviewFilesListParams {
  scope?: WebviewFileScope;
}

/** Download bytes already available to the extension onto the user's device. */
export type WebviewFilesDownloadParams = Pick<WebviewFilesUploadParams, "name" | "data" | "mimeType">;

/** Browsers report initiation only; desktop reports the completed write or dialog cancellation. */
export type WebviewFilesSaveResult = { status: "initiated" } | { status: "saved" } | { status: "cancelled" };

export interface WebviewFilesDeleteParams {
  id: string;
}

// One bridge method covers every artifact read; the operation is in the params,
// mirroring terminal.session. The mount is always the mount's local id.
export type WebviewArtifactsReadParams =
  | { op: "list"; mount: string; prefix?: string }
  | { op: "readText"; mount: string; path: string }
  | { op: "imageUrl"; mount: string; path: string };

export interface WebviewCommandsDiscoverParams {
  /** Runtime contract id from `contractRefId`; it must match a declared `commands.discover:<id>` scope. */
  contractId: string;
}

/** A discovered command, with its title and extension name in the user's language. */
export interface WebviewCommandImplementation {
  /** Pass it as `commandId` to `commands.execute`. */
  commandId: string;
  command: { extensionId: string; kind: "command"; id: string };
  extensionId: string;
  extensionName: string;
  title: string;
  description?: string;
}

export interface WebviewArtifactFile {
  path: string;
  size: number;
  mediaType: string;
}

/** Reads mirror `ctx.account`. A missing project id means the webview's project. */
export interface WebviewKeyboardEventParams {
  key?: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
}

/** A host-owned chord. Guests receive resolved keys, without parsing platform syntax. */
export interface WebviewKeyboardShortcut {
  id: string;
  /** Only these host navigation intents may be relayed by untrusted nested content. */
  entry?: "mode" | "tab" | "panel";
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  /** Let editable controls retain typing, native undo and their own shortcuts. */
  ignoreInputs?: boolean;
}

export interface WebviewKeyboardShortcutRequest {
  id: string;
  repeat: boolean;
  nested?: boolean;
  inputFocus?: boolean;
}

export interface WebviewResourceActionChoice {
  /** Omit for a radio choice; action rows can navigate a paged list without changing its value. */
  kind?: "action";
  closeOnSelect?: boolean;
  id: string;
  label: string;
  selected?: boolean;
  disabled?: boolean;
}

/** Values that a view shows in one of its extension's controls views before they are saved. */
export interface WebviewControlsLiveParams {
  view: string;
  values: ControlValueMap;
}

/** What someone is changing in that controls view. Empty once every change is saved or taken back. */
export interface WebviewControlsLiveEvent {
  view: string;
  edits: ControlValueMap;
}

export interface WebviewHostCapabilityParams {
  "performance.read": PerformanceReadRequest;
  "performance.control": PerformanceControlRequest;
  "harnesses.read": { harnessId?: string; model?: string; preferProjectDefault?: boolean };
  "resources.actions":
    | { operation: "list"; resource: ResourceRef }
    | { operation: "execute"; resource: ResourceRef; key: string };
  "resources.changes.observed": { receipt: string | null };
  "resources.actions.register":
    | {
        operation: "register";
        registrationId: string;
        resource: ResourceRef;
        label: string;
        icon?: string;
        /** One mutually exclusive native menu group, sharing a single live-view lease. */
        choices?: readonly WebviewResourceActionChoice[];
      }
    | {
        operation: "update-choices";
        registrationId: string;
        choices: readonly WebviewResourceActionChoice[];
        label?: string;
      }
    | { operation: "unregister"; registrationId: string }
    | { operation: "complete"; requestId: string; error?: string };
  "commands.execute": WebviewCommandsExecuteParams;
  "commands.query": WebviewCommandQueryRequest;
  "resources.live":
    | { operation: "open"; id: string; visible: true }
    | { operation: "send"; id: string; message: ResourceLiveMessage }
    | { operation: "close"; id: string };
  "commands.stream": WebviewCommandsStreamParams;
  "controls.live": WebviewControlsLiveParams;
  "editing.session": WebviewEditingSessionParams;
  "editing.text": TextEditingRequest;
  "page.params.update": WebviewPageParamsUpdateParams;
  "navigation.open": WebviewNavigationOpenParams;
  "placement.close": Record<string, never>;
  "placement.setUnsavedChanges": WebviewPlacementSetUnsavedChangesParams;
  "notification.show": CommandNotice | WebviewNotificationShowParams;
  "preferences.get":
    | WebviewPreferencesGetParams
    | { op: "query"; query: WebviewServiceQueryRequest<WebviewPreferenceQuery> };
  "preferences.set": WebviewPreferencesSetParams;
  "extension.settings.all": Record<string, never>;
  "extension.settings.get": WebviewExtensionSettingKeyParams;
  "extension.settings.set": WebviewExtensionSettingSetParams;
  "extension.settings.delete": WebviewExtensionSettingKeyParams;
  "files.upload": WebviewFilesUploadParams;
  "files.download": WebviewFilesDownloadParams;
  "files.save": WebviewFilesDownloadParams;
  /** @deprecated Use extension commands and owned storage. */
  "files.list": WebviewFilesListParams;
  /** @deprecated Use extension commands and owned storage. */
  "files.delete": WebviewFilesDeleteParams;
  "artifacts.read": WebviewArtifactsReadParams;
  "commands.discover": WebviewCommandsDiscoverParams;
  "account.read": WebviewAccountReadParams;
  "account.manage": WebviewAccountManageParams;
  "host.dispatchKeyboardEvent": WebviewKeyboardEventParams;
}

export interface WebviewHostCapabilityResults {
  "performance.read": PerformanceReadResult | WebviewCommandQuerySnapshot;
  "performance.control": void;
  "harnesses.read": {
    harnesses: AgentInfo[];
    models: AgentModel[];
    schema?: HarnessParamsInfo;
    defaults?: Record<string, string | boolean>;
    selection?: ExtensionHarnessInput;
    /** Confirms that this host honored preferProjectDefault and ignored picker history. */
    usedProjectDefaults?: boolean;
  };
  "resources.actions": WebviewResourceAction[];
  "resources.actions.register": void;
  "resources.changes.observed": void;
  "commands.execute": { outcome: CommandOutcome };
  "commands.query": WebviewCommandQuerySnapshot | undefined;
  "resources.live": ResourceLiveResult;
  "commands.stream": { operation: "start" | "cancel" | "ack"; accepted: true };
  "controls.live": void;
  "editing.session": WebviewEditingSnapshot | undefined;
  "editing.text": TextEditingResult;
  "page.params.update": { location: PageLocation };
  "navigation.open": void;
  "placement.close": void;
  "placement.setUnsavedChanges": void;
  "notification.show": void;
  "preferences.get": WebviewPreferencesSetParams["value"] | WebviewCommandQuerySnapshot | undefined;
  "preferences.set": { name: string; value: WebviewPreferencesSetParams["value"] };
  "extension.settings.all": Record<string, unknown>;
  "extension.settings.get": unknown;
  "extension.settings.set": { key: string; value: unknown };
  "extension.settings.delete": void;
  "files.upload": ExtensionBlobRef;
  /** The browser accepted the download; completion and cancellation belong to its download UI. */
  "files.download": void;
  "files.save": WebviewFilesSaveResult;
  /** @deprecated Use extension commands and owned storage. */
  "files.list": { files: ExtensionBlobRef[] };
  /** @deprecated Use extension commands and owned storage. */
  "files.delete": void;
  "artifacts.read": WebviewArtifactFile[] | string;
  "commands.discover": WebviewCommandImplementation[];
  "account.read":
    | WebviewAccountResult<Exclude<WebviewAccountReadParams, { op: "query" }>>
    | WebviewCommandQuerySnapshot
    | undefined;
  "account.manage": WebviewAccountResult<WebviewAccountManageParams>;
  "host.dispatchKeyboardEvent": void;
}

export interface WebviewResourceAction {
  key: string;
  label: string;
  commandId?: string;
  /** Workbench icon name. */
  icon?: string;
  /** Image URL that replaces `icon` when present. */
  iconSrc?: string;
  /** Help text, or the reason the action is disabled. */
  description?: string;
  isDisabled?: boolean;
  separatorBefore?: boolean;
  group?: { id: string; label?: string };
}

export type WebviewHostCapabilityResult<
  Capability extends WebviewHostCapability,
  Params extends WebviewHostCapabilityParams[Capability] = WebviewHostCapabilityParams[Capability],
> = Capability extends "performance.read"
  ? Params extends { operation: "query" }
    ? WebviewCommandQuerySnapshot | undefined
    : PerformanceReadResult
  : Capability extends "preferences.get"
    ? Params extends { op: "query" }
      ? WebviewCommandQuerySnapshot | undefined
      : WebviewPreferencesSetParams["value"] | undefined
    : Capability extends "editing.text"
      ? TextEditingResult<Extract<Params, TextEditingRequest>>
      : Capability extends "account.read" | "account.manage"
        ? Params extends { op: "query" }
          ? WebviewCommandQuerySnapshot | undefined
          : Params extends {
                op:
                  | "projectPrivacyStatus"
                  | "deleteProjectPrivateData"
                  | Exclude<keyof ExtensionAccountApi, "projectPrivacy">;
              }
            ? WebviewAccountResult<Params>
            : WebviewHostCapabilityResults[Capability]
        : Capability extends "artifacts.read"
          ? Params extends { op: "list" }
            ? WebviewArtifactFile[]
            : Params extends { op: "readText" | "imageUrl" }
              ? string
              : WebviewHostCapabilityResults[Capability]
          : WebviewHostCapabilityResults[Capability];
