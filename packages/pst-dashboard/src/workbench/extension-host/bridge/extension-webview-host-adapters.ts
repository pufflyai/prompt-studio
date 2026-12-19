import type { CommandExecutionResult } from "@pstdio/sdk/api";
import type { CommandStreamClientEvent } from "@pstdio/sdk/client";
import type {
  CommandNotice,
  ExtensionAccountApi,
  MaybePromise,
  NavigationTarget,
  PageLocation,
  WebviewArtifactsReadParams,
  WebviewCommandsExecuteParams,
  WebviewEditingSessionParams,
  WebviewEditingSnapshot,
  WebviewExtensionSettingSetParams,
  WebviewFilesDeleteParams,
  WebviewFilesDownloadParams,
  WebviewFilesListParams,
  WebviewFilesUploadParams,
  WebviewHostCapabilityParams,
  WebviewHostCapabilityResults,
  WebviewNotificationActionParams,
  WebviewNotificationResolveParams,
  WebviewPageParamsUpdateParams,
  WebviewPreferencesGetParams,
  WebviewPreferencesSetParams,
} from "pstdio-api-contracts/extension-kernel";
import type { PerformanceDiagnosticsAdapter } from "pstdio-api-contracts/performance-diagnostics";
import type { HostEventPublisher } from "pstdio-extensions/bridge/host";
import type { WorkbenchTerminalController } from "../../model";

export interface ExtensionWebviewSettingsAdapter {
  all(): MaybePromise<Record<string, unknown>>;
  get(key: string): MaybePromise<unknown>;
  set(key: string, value: WebviewExtensionSettingSetParams["value"]): MaybePromise<{ value: unknown }>;
  delete(key: string): MaybePromise<void>;
}

export interface ExtensionWebviewNotificationsAdapter {
  show?(notice: CommandNotice): MaybePromise<unknown>;
  create?(input: WebviewNotificationActionParams): MaybePromise<WebviewHostCapabilityResults["notification.action"]>;
  resolve?(input: WebviewNotificationResolveParams): MaybePromise<WebviewHostCapabilityResults["notification.resolve"]>;
}

export interface ExtensionWebviewPreferencesAdapter {
  get(
    name: string,
    scope?: WebviewPreferencesGetParams["scope"],
  ): MaybePromise<WebviewPreferencesSetParams["value"] | undefined>;
  set(
    name: string,
    value: WebviewPreferencesSetParams["value"],
    scope: NonNullable<WebviewPreferencesSetParams["scope"]>,
  ): MaybePromise<void>;
}

export interface ExtensionWebviewFilesAdapter {
  download?(input: WebviewFilesDownloadParams): MaybePromise<void>;
  save?(input: WebviewFilesDownloadParams): MaybePromise<WebviewHostCapabilityResults["files.save"]>;
  upload(input: WebviewFilesUploadParams): MaybePromise<WebviewHostCapabilityResults["files.upload"]>;
  list(input: WebviewFilesListParams): MaybePromise<WebviewHostCapabilityResults["files.list"]>;
  delete(input: WebviewFilesDeleteParams): MaybePromise<void>;
}

export interface ExtensionWebviewHostAdapters {
  preferenceQueries?: Pick<
    ReturnType<typeof import("./webview-preference-queries").createWebviewPreferenceQueries>,
    "request" | "seeds"
  >;
  accountQueries?: {
    request(
      input: import("pstdio-api-contracts/extension-kernel").WebviewServiceQueryRequest<
        import("pstdio-api-contracts/extension-kernel").WebviewAccountQuery
      >,
    ): Promise<import("pstdio-api-contracts/extension-kernel").WebviewCommandQuerySnapshot | undefined>;
  };
  performanceQueries?: {
    request(
      input: import("pstdio-api-contracts/extension-kernel").WebviewServiceQueryRequest<
        import("pstdio-api-contracts/extension-kernel").WebviewPerformanceQuery
      >,
    ): Promise<import("pstdio-api-contracts/extension-kernel").WebviewCommandQuerySnapshot | undefined>;
  };
  commandQueries?: Pick<
    ReturnType<typeof import("./webview-command-queries").createWebviewCommandQueryAdapter>,
    "request"
  >;
  textEditing?: {
    request<Request extends WebviewHostCapabilityParams["editing.text"]>(
      input: Request,
    ): Promise<import("pstdio-api-contracts/extension-kernel").TextEditingResult<Request>>;
  };
  performance?: PerformanceDiagnosticsAdapter;
  /** Lists commands that implement a contract. The bridge gate has already checked the contract grant. */
  commandContracts?: {
    discover(
      input: WebviewHostCapabilityParams["commands.discover"],
    ): MaybePromise<WebviewHostCapabilityResults["commands.discover"]>;
  };
  harnesses?: {
    read(
      input: WebviewHostCapabilityParams["harnesses.read"],
    ): MaybePromise<WebviewHostCapabilityResults["harnesses.read"]>;
  };
  resourceActions?: (
    input: WebviewHostCapabilityParams["resources.actions"],
  ) => MaybePromise<WebviewHostCapabilityResults["resources.actions"]>;
  registerResourceAction?: (input: WebviewHostCapabilityParams["resources.actions.register"]) => MaybePromise<void>;
  executeCommand?(
    input: WebviewCommandsExecuteParams,
    signal?: AbortSignal,
    invocation?: import("../../model/registries/navigation/navigation-registry").NavigationInvocationContext,
  ): MaybePromise<unknown>;
  /** Captured persistence authority used only after editing admission; it outlives its presentation. */
  executeEditingCommand?: ExtensionWebviewHostAdapters["executeCommand"];
  streamCommand?(input: WebviewCommandsExecuteParams, signal: AbortSignal): AsyncIterable<CommandStreamClientEvent>;
  commandCompleted?(response: CommandExecutionResult): void;
  hostEvents?: HostEventPublisher;
  editing?: {
    request(
      input: WebviewEditingSessionParams,
      execute: (input: WebviewCommandsExecuteParams, signal?: AbortSignal) => Promise<unknown>,
    ): Promise<WebviewEditingSnapshot | undefined>;
  };
  navigation?: { open(target: NavigationTarget): MaybePromise<unknown> };
  pageParams?: { update(params: WebviewPageParamsUpdateParams["params"]): MaybePromise<PageLocation> };
  placement?: {
    close(): MaybePromise<void>;
    /** Show or clear the unsaved-changes dot on the calling editor's own tab. */
    setUnsavedChanges?(unsaved: boolean): MaybePromise<void>;
  };
  notifications?: ExtensionWebviewNotificationsAdapter;
  settings?: ExtensionWebviewSettingsAdapter;
  preferences?: ExtensionWebviewPreferencesAdapter;
  files?: ExtensionWebviewFilesAdapter;
  artifacts?: { read(input: WebviewArtifactsReadParams): MaybePromise<WebviewHostCapabilityResults["artifacts.read"]> };
  /** The host's Cloud account. Methods without a project id use the webview's project. */
  account?: Omit<ExtensionAccountApi, "workspaceSession" | "workspaceRequest">;
  terminal?: WorkbenchTerminalController;
}
