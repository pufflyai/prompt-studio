import type {
  ArtifactMount,
  CommandInvocation,
  CommandOutcome,
  CommandSource,
  EventDeliveryResult,
  ExtensionAccountApi,
  ExtensionActivityApi,
  ExtensionArtifactApi,
  ExtensionAutomationApi,
  ExtensionConnectionsApi,
  ExtensionContextBase,
  ExtensionDiagnosticsApi,
  ExtensionFilesApi,
  ExtensionLoggerApi,
  ExtensionManagementApi,
  ExtensionNetApi,
  ExtensionNotifyApi,
  ExtensionPackageFilesApi,
  ExtensionProcessApi,
  ExtensionProjectContext,
  ExtensionSessionsApi,
  ExtensionSettingsApi,
  ExtensionSkillsApi,
  ExtensionTerminalApi,
  ExtensionViewsApi,
  ExtensionWorkspacesApi,
  JsonObject,
  JsonValue,
  RecordsResourcesApi,
  RecordsStorageApi,
  ResourceRef,
  SlotInvocationContext,
  WorkbenchAttachmentInvocationContext,
  WorkspaceFilesMount,
} from "@pstdio/sdk/extensions";
import type {
  ExtensionApiMode,
  LegacyExtensionResourcesApi as ExtensionResourcesApi,
  LegacyExtensionStorageApi as ExtensionStorageApi,
  HostExtensionContext,
  LegacyExtensionActivityApi,
  LegacyExtensionSessionsApi,
} from "pst-api-contracts/extension-host";
import type { NavigationScope } from "./navigation-scope";
import type { InvocationScope } from "./scope";

export const DEFAULT_MAX_COMMAND_DEPTH = 10;

/**
 * Host helpers that create resources. They are rebound to the invocation that uses them,
 * so everything they create is released when that invocation ends.
 */
export type ScopedHostApis = Pick<
  CommandRunnerEnvironment,
  | "sessions"
  | "resources"
  | "workspaces"
  | "connections"
  | "process"
  | "terminal"
  | "storage"
  | "artifacts"
  | "projectFiles"
  | "workspaceFiles"
  | "packageFiles"
  | "extensionFiles"
  | "files"
  | "skills"
  | "settings"
  | "extensions"
  | "account"
  | "diagnostics"
>;

export interface CommandRunnerEnvironment {
  extensionApiMode?: Extract<ExtensionApiMode, { storage: "legacy" }>;
  run?: { readonly id: string };
  schedule?: { readonly occurrence: string };
  /** Supplied only by the authenticated host boundary, never command metadata. */
  protectInputs?: boolean;
  invocationAuthority?: import("@pstdio/sdk/extensions").InvocationAuthority;
  project: ExtensionProjectContext;
  /** Host workspace id when the environment is built for a worktree-backed workspace. */
  workspaceId?: string;
  storage: ExtensionStorageApi;
  resources: ExtensionResourcesApi;
  views?: ExtensionViewsApi;
  artifacts: ExtensionArtifactApi;
  projectFiles?: ArtifactMount;
  workspaceFiles?: WorkspaceFilesMount;
  packageFiles: ExtensionPackageFilesApi;
  extensionFiles?: ArtifactMount;
  files: ExtensionFilesApi;
  skills?: ExtensionSkillsApi;
  extensions?: ExtensionManagementApi;
  sessions: LegacyExtensionSessionsApi;
  workspaces: ExtensionWorkspacesApi;
  notifications?: ExtensionContextBase["notifications"];
  activity: LegacyExtensionActivityApi;
  /** Attribute command-generated Activity to the invocation rather than its resource owner. */
  activityForInvocation?: (source?: CommandSource) => LegacyExtensionActivityApi;
  notify: ExtensionNotifyApi;
  automation: ExtensionAutomationApi;
  process: ExtensionProcessApi;
  net: ExtensionNetApi;
  connections?: ExtensionConnectionsApi;
  /** Cloud account owner; absent when the host has no native account. */
  account?: ExtensionAccountApi;
  /** Host PTY supervisor; absent when the host does not support terminals. */
  terminal?: ExtensionTerminalApi;
  /** Host process profiling; absent when the host does not offer it. */
  diagnostics?: ExtensionDiagnosticsApi;
  settings: ExtensionSettingsApi;
  /** Rebinds every resource-creating host helper to the invocation that uses it. */
  withScope: (scope: InvocationScope, authority?: CommandRunnerEnvironment["invocationAuthority"]) => ScopedHostApis;
}

/** Records hosts provide the new surface in full; they never inherit legacy storage methods. */
export interface RecordsCommandRunnerEnvironment
  extends Omit<
    CommandRunnerEnvironment,
    "extensionApiMode" | "storage" | "resources" | "activity" | "activityForInvocation" | "withScope" | "sessions"
  > {
  extensionApiMode: Extract<ExtensionApiMode, { storage: "records" }>;
  storage: RecordsStorageApi;
  resources: RecordsResourcesApi;
  activity: ExtensionActivityApi;
  activityForInvocation?: (source?: CommandSource) => ExtensionActivityApi;
  sessions: ExtensionSessionsApi;
  withScope: (
    scope: InvocationScope,
    authority?: CommandRunnerEnvironment["invocationAuthority"],
  ) => RecordsScopedHostApis;
}
export type RecordsScopedHostApis = Omit<ScopedHostApis, "storage" | "resources" | "sessions"> & {
  storage: RecordsStorageApi;
  resources: RecordsResourcesApi;
  sessions: ExtensionSessionsApi;
};
export type HostCommandRunnerEnvironment = CommandRunnerEnvironment | RecordsCommandRunnerEnvironment;

export interface BuildEnvironmentInput {
  projectId: string;
  extensionId: string;
  /** Package name of the owning extension. */
  name: string;
  /** Repo context of the invocation, when run against a project repo (CLI). */
  /** Resolved working directory of the workspace, threaded by workspace lifecycle events. */
  workspaceDir?: string;
  /** Host workspace id of the invocation, when run from inside a worktree-backed workspace. */
  workspaceId?: string;
}

export type ExtensionInvocationAuthorization = <T>(extensionId: string, invoke: () => T | Promise<T>) => Promise<T>;

export interface CommandRunnerHostDeps {
  buildEnvironment: (
    input: BuildEnvironmentInput,
  ) => Promise<HostCommandRunnerEnvironment> | HostCommandRunnerEnvironment;
  /** Pins host runtime state while a handler or its nested invocation uses it. */
  guardInvocation?: <T>(signal: AbortSignal | undefined, invoke: (signal?: AbortSignal) => Promise<T>) => Promise<T>;
  /** Rechecks the selected source at the point where its handler is invoked. */
  authorizeInvocation?: ExtensionInvocationAuthorization;
  /** Reports the source that needs a reload, including failures inside nested commands. */
  onCommandFailure?: (extensionId: string, commandId: string, err: unknown) => void;
  onExtensionReloadRequired?: (extensionId: string, reason: string) => void;
  /** Receives each transient extension event before its hooks run. */
  onWillDispatchEvent?: (
    eventId: string,
    refresh?: import("pst-api-contracts/extension-kernel").QueryChangeEnvelope,
  ) => void;
  /** Receives each transient extension event after its hooks have run. */
  onDidDispatchEvent?: (
    eventId: string,
    refresh?: import("pst-api-contracts/extension-kernel").QueryChangeEnvelope,
  ) => void;
  /** Optional logger forwarded to extension contexts. */
  logger?: ExtensionLoggerApi;
  /** Binds each command, middleware and hook context to its owning extension. */
  createLogger?: (extensionId: string) => ExtensionLoggerApi;
  /** Maximum nested command depth. Defaults to 10. */
  maxDepth?: number;
  /** Generates invocation/delivery ids. Defaults to crypto.randomUUID(). */
  generateId?: () => string;
}

export interface CommandExecuteInput {
  onChunk?: (chunk: JsonValue) => Promise<void>;
  commandId: string;
  projectId: string;
  params?: JsonObject;
  resource?: ResourceRef;
  attachment?: WorkbenchAttachmentInvocationContext;
  slot?: SlotInvocationContext;
  /** Resolved working directory of the workspace the command runs from. */
  workspaceDir?: string;
  /** Host workspace id the command runs from. */
  workspaceId?: string;
  source?: CommandSource;
  metadata?: JsonObject;
  /** Host-owned cancellation for the complete command chain. */
  signal?: AbortSignal;
}

export interface HostCommandExecuteInput<TResult = unknown> extends CommandExecuteInput {
  run(invocation: CommandInvocation): Promise<TResult> | TResult;
}

export interface CommandRunner {
  buildExtensionContext(input: BuildEnvironmentInput, scope?: InvocationScope): Promise<HostExtensionContext>;
  execute(input: CommandExecuteInput): Promise<CommandOutcome>;
  executeHostCommand<TResult = unknown>(input: HostCommandExecuteInput<TResult>): Promise<CommandOutcome<TResult>>;
  dispatchEvent(input: ExtensionEventDispatchInput): Promise<EventDeliveryResult>;
}

export interface InternalExecuteInput extends CommandExecuteInput {
  collectionQuery?: import("./collection-query").CollectionQueryPolicy;
  navigationScope?: NavigationScope;
  depth: number;
  withoutInvocationSubject?: boolean;
}

export interface ExtensionEventDispatchInput {
  eventId: string;
  projectId: string;
  payload?: JsonObject;
  refresh?: import("pst-api-contracts/extension-kernel").QueryChangeEnvelope;
}
