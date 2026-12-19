import type { ListProjectExtensionsResponse } from "../../extensions/install";
import type { TerminalSessionHandle, TerminalSessionRequest } from "../../extensions.terminal";
import type { CreateNotificationInput, Notification, NotificationStatus } from "../../notifications/types";
import type { Skill } from "../../skills";
import type { ExtensionAccountApi } from "./account";
import type { ExtensionAutomationApi } from "./automation";
import type {
  CommandHelpersApi,
  CommandMiddlewareResult,
  CommandNotice,
  CommandSource,
  WorkbenchAttachmentInvocationContext,
} from "./commands";
import type { ExtensionConnectionsApi, ExtensionLoggerApi } from "./connections";
import type { ExtensionDiagnosticsApi } from "./diagnostics";
import type { EventDeliveryResult, EventRef } from "./events";
import type { JsonObject, JsonValue, MaybePromise, Struct } from "./json";
import type { NavigationTarget } from "./navigation-target";
import type { ProcessHandle, ProcessSpawnInput } from "./process-spawn";
import type { ResourceActivityApi } from "./resource-activity";
import type { RendererContext, ResourceRef } from "./resources";
import type { ExtensionViewsApi } from "./saved-views";
import type { ExtensionSessionsApi } from "./sessions";
import type { SlotInvocationContext } from "./slots";
import type { RecordsResourcesApi, RecordsStorageApi } from "./storage-items";
import type { ExtensionWorkspacesApi } from "./workspaces";

export type {
  ExtensionBlobInput,
  ExtensionBlobRef,
  ExtensionBlobsApi,
} from "./storage";

export interface ArtifactFile {
  path: string;
  size?: number;
  updatedAt?: string;
}

export interface ArtifactMount {
  exists(path: string): Promise<boolean>;
  readText(path: string): Promise<string>;
  writeText(path: string, value: string): Promise<void>;
  /** Replace existing text. Fails if missing and never recreates a concurrently deleted file. */
  updateText(path: string, value: string): Promise<void>;
  readBytes(path: string): Promise<Uint8Array>;
  writeBytes(path: string, value: Uint8Array): Promise<void>;
  list(pattern?: string): Promise<ArtifactFile[]>;
  listDirs(path?: string): Promise<string[]>;
  delete(path: string): Promise<void>;
}

export type ExtensionPackageFilesApi = Pick<ArtifactMount, "exists" | "readText" | "readBytes" | "list" | "listDirs">;

export interface WorkspaceSyncFile {
  /** Path relative to the `dir` passed to {@link WorkspaceFilesMount.syncDir}. */
  path: string;
  content: string;
}

export interface WorkspaceFilesMount extends ArtifactMount {
  /**
   * Write each file atomically (temp + rename) and prune files managed by an earlier sync that are no
   * longer present. Other files under `dir` are preserved. Idempotent and safe to re-run on every
   * catalog change; a live agent's dir-watcher only ever sees complete files.
   */
  syncDir(dir: string, files: WorkspaceSyncFile[]): Promise<void>;
}

export interface ExtensionArtifactApi {
  mount(key: string): ArtifactMount;
}

/** Host-managed local files owned by one provider's workspace identity. */
export interface WorkspaceProviderDirectory {
  readonly path: string;
  readonly files: ArtifactMount;
  /** Remove only this workspace's managed directory; its record and history remain host-owned. */
  remove(): Promise<void>;
}

export interface ExtensionFilesApi {
  readText(fileId: string): Promise<string>;
  writeText(fileId: string, value: string): Promise<void>;
  createText(input: { name: string; content: string; metadata?: JsonObject }): Promise<{ id: string }>;
  delete(fileId: string): Promise<void>;
}

export interface ExtensionManagementApi {
  /** Installed instances and current catalog for this invocation's project. */
  list<RegistryOrigins extends boolean = false>(options?: {
    registryOrigins?: RegistryOrigins;
  }): Promise<ListProjectExtensionsResponse<RegistryOrigins>>;
  list(options?: { registryOrigins?: false }): Promise<ListProjectExtensionsResponse>;
  /** Queue an explicit published full ID or catalog selection for this project without waiting for installation. */
  install(installNames: string[]): Promise<void>;
}

export interface ExtensionSkillsApi {
  /** The project's resolved skill catalog (DB skills + extension-contributed skills, deduped). */
  list(): Promise<Skill[]>;
}

export type { SessionHistoryApi, SessionHistoryHit, SessionHistoryPage, SessionHistoryQuery } from "./session-history";
export type {
  ExtensionHarnessInput,
  ExtensionSession,
  ExtensionSessionPage,
  ExtensionSessionQuery,
  ExtensionSessionResource,
  ExtensionSessionSummary,
  ExtensionSessionsApi,
  ExtensionSessionUsage,
  SessionExit,
  SessionExitCause,
  SessionRunSnapshot,
  SessionSubmissionInput,
  SessionSubmissionReceipt,
  SessionSubmissionsApi,
} from "./sessions";

export interface ExtensionEventsApi {
  /** `refresh` is shared invalidation metadata; hook payloads remain private to their delivery. */
  emit<TPayload extends Struct>(
    event: EventRef<TPayload> | string,
    payload: TPayload,
    options?: { refresh?: Omit<import("./events").QueryChangeEnvelope, "projectId"> },
  ): Promise<EventDeliveryResult>;
}

export interface ExtensionActivityApi extends ResourceActivityApi {
  /** Resource owners may preserve immutable historical evidence during migration. */
  importEntry(
    resource: ResourceRef,
    input: import("../../resource-activity").ResourceActivityImport,
  ): Promise<import("../../resource-activity").ResourceActivityEntry>;
}

export interface ExtensionNotifyApi {
  toast(notice: CommandNotice): Promise<void>;
  /** @deprecated The inbox retires in API 0.7. Publish durable feedback using ctx.activity.publish. */
  action(input: Omit<CreateNotificationInput, "projectId">): Promise<Notification>;
  /** @deprecated Inbox status changes retire in API 0.7 without a replacement. */
  setStatus(id: string, status: "done" | "dismissed"): Promise<Notification | null>;
  /** @deprecated Inbox status changes retire in API 0.7 without a replacement. */
  setStatusByKey(key: string, status: "done" | "dismissed"): Promise<Notification[]>;
  /** @deprecated Inbox status changes retire in API 0.7 without a replacement. */
  resolve(input: {
    id?: string;
    dedupeKey?: string;
    /** @deprecated Inbox status changes retire in API 0.7 without a replacement. */
    status?: Extract<NotificationStatus, "done" | "dismissed" | "expired">;
  }): Promise<Notification[]>;
  /** @deprecated Inbox status changes retire in API 0.7 without a replacement. */
  dismiss(input: { id?: string; dedupeKey?: string }): Promise<Notification[]>;
}

export interface ProcessRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface ProcessRunInput {
  command: string[];
  cwd?: string;
  env?: Record<string, string>;
  /**
   * Host variables to pass to this child, by name. Each name must be listed in the package's
   * `pstdio.processEnvironment` and allowed by the user for this project and extension source.
   * The host adds the values to the child only; they are never returned to the extension.
   * `env` cannot set a name listed here.
   */
  envFromHost?: string[];
  timeoutMs?: number;
}

export interface ExtensionProcessApi {
  run(input: ProcessRunInput): Promise<ProcessRunResult>;
  runOrThrow(input: ProcessRunInput): Promise<ProcessRunResult>;
  /**
   * Starts an independent process with no attached standard streams.
   * It survives runtime and desktop shutdown and does not delay host exit.
   * The extension owns the child's lifetime and must arrange its cleanup.
   */
  spawnDetached(input: Omit<ProcessRunInput, "timeoutMs">): Promise<{ pid?: number }>;
  /**
   * Starts a child with writable stdin and streamed stdout and stderr, and returns its handle at
   * once. The host owns the child: it stops it when its `lifetime` ends. Start failures reject
   * `started` with a coded error; `exited` and the final `exit` event still arrive.
   */
  spawn(input: ProcessSpawnInput): ProcessHandle;
}

export type { TerminalEvent, TerminalSessionHandle, TerminalSessionRequest } from "../../extensions.terminal";

/** Opens long-lived, interactive PTY sessions. Complements {@link ExtensionProcessApi}'s run-to-completion model. */
export interface ExtensionTerminalApi {
  openSession(request: TerminalSessionRequest): TerminalSessionHandle;
}

export interface ExtensionNetApi {
  findFreePort(input?: { host?: string }): Promise<number>;
}

export interface ExtensionSettingsApi<TSettings extends Record<string, unknown> = Record<string, unknown>> {
  all(): Promise<Partial<TSettings>>;
  get<TKey extends keyof TSettings & string>(key: TKey): Promise<TSettings[TKey] | undefined>;
  set<TKey extends keyof TSettings & string>(key: TKey, value: TSettings[TKey]): Promise<void>;
  delete<TKey extends keyof TSettings & string>(key: TKey): Promise<void>;
}

export interface ExtensionProjectContext {
  id: string;
  name: string;
  shorthand: string;
}

export interface ExtensionContextBase<TSettings extends Record<string, unknown> = Record<string, unknown>> {
  projectId: string;
  /** Host workspace id when the command runs from inside a worktree-backed workspace. */
  workspaceId?: string;
  project: ExtensionProjectContext;
  extensionId: string;
  /** Extension package name. Used for grouping/prefixing user-facing references. */
  name: string;
  source?: CommandSource;
  storage: RecordsStorageApi;
  resources: RecordsResourcesApi;
  views: ExtensionViewsApi;
  /** Records navigation for the invoking UI; headless execution opens nothing. */
  navigation: { open(target: NavigationTarget): void };
  artifacts: ExtensionArtifactApi;
  /** Project files through the default workspace. Operations require a ready workspace with file access. */
  projectFiles?: ArtifactMount;
  /** Files of the workspace this context targets, scoped to its working dir. */
  workspaceFiles?: WorkspaceFilesMount;
  /** Available during workspace provider lifecycle calls, including before the target is ready. */
  localDirectory?(): Promise<WorkspaceProviderDirectory>;
  /** Read-only files packaged with the installed extension, scoped to its package root. */
  packageFiles: ExtensionPackageFilesApi;
  /** Project directory allocated to this extension. Present wherever projectFiles is present. */
  extensionFiles?: ArtifactMount;
  files: ExtensionFilesApi;
  /** Project skill catalog. Present where the host wires it (command/event contexts). */
  skills?: ExtensionSkillsApi;
  sessions: ExtensionSessionsApi;
  workspaces: ExtensionWorkspacesApi;
  commands: CommandHelpersApi;
  events: ExtensionEventsApi;
  /** Request a live, opt-in desktop alert for a resource owned by this extension. */
  notifications: {
    desktop(input: {
      title: string;
      body?: string;
      target: { type: string; id: string };
      dedupeKey: string;
    }): Promise<void>;
  };
  activity: ExtensionActivityApi;
  notify: ExtensionNotifyApi;
  automation: ExtensionAutomationApi;
  process: ExtensionProcessApi;
  /** Interactive PTY sessions. Present only where the host wires a terminal supervisor (e.g. the workbench panel). */
  terminal?: ExtensionTerminalApi;
  net: ExtensionNetApi;
  connections: ExtensionConnectionsApi;
  logger: ExtensionLoggerApi;
  settings: ExtensionSettingsApi<TSettings>;
  /** Available on hosts supporting project extension management. */
  extensions?: ExtensionManagementApi;
  /** This device's Cloud account, its devices and each project's sync status. */
  account: ExtensionAccountApi;
  /** Host process profiling for verified extensions from the configured registry. Present in command, hook and event contexts. */
  diagnostics?: ExtensionDiagnosticsApi;
}

export interface CommandStreamWriter<TChunk extends JsonValue = JsonValue> {
  /** Waits for the reader. Ordinary command calls discard chunks. */
  write(chunk: TChunk): Promise<void>;
}

/** Identity verified by this host. Source strings and invocation metadata never establish it. */
export type InvocationSubject =
  | { kind: "human"; principalId: string }
  | { kind: "session-request"; sessionId: string; requestId: string; deviceId: string }
  | { kind: "automation"; runId: string; commandRef: string; deviceId: string };

/** Authentication evidence only; extensions still own domain permissions and grants. */
export interface InvocationAuthority {
  version: 1;
  projectId: string;
  deviceId: string;
  /** Null means the host supports this contract but the caller has no verified subject. */
  subject: InvocationSubject | null;
}

export interface CommandContext<
  TSettings extends Record<string, unknown> = Record<string, unknown>,
  TChunk extends JsonValue = JsonValue,
> extends ExtensionContextBase<TSettings> {
  stream: CommandStreamWriter<TChunk>;
  commandId: string;
  invocationId: string;
  /** Stable effect identity for automation retries; otherwise identifies this command invocation. */
  run: { readonly id: string };
  /** Present for scheduled commands. Use this occurrence identity to record extension-owned history. */
  schedule?: { readonly occurrence: string };
  /** Aborts when the host cancels this command run. Handlers must stop external side effects when it fires. */
  signal: AbortSignal;
  invocation: {
    /** Present on supporting hosts, including when subject is null. Never supplied by command params. */
    readonly authority?: InvocationAuthority;
    readonly source?: CommandSource;
    readonly attachment?: WorkbenchAttachmentInvocationContext;
    readonly slot?: SlotInvocationContext;
    readonly metadata?: JsonObject;
  };
  resource?: ResourceRef;
  attachment?: WorkbenchAttachmentInvocationContext;
  slot?: SlotInvocationContext;
}

export type CommandMiddlewareContext = CommandContext;

export type CommandMiddlewareHandler<TParams extends Struct = Struct> = (
  ctx: CommandMiddlewareContext,
  params: TParams,
) => MaybePromise<CommandMiddlewareResult<TParams>>;

export type CommandRunHandler<
  TParams extends Struct = Struct,
  TResult = unknown,
  TSettings extends Record<string, unknown> = Record<string, unknown>,
  TChunk extends JsonValue = JsonValue,
> = (ctx: CommandContext<TSettings, TChunk>, params: TParams) => MaybePromise<TResult>;

export type RendererCallback<
  TInput extends Struct = Struct,
  TResult = unknown,
  TSettings extends Record<string, unknown> = Record<string, unknown>,
> = (ctx: ExtensionContextBase<TSettings>, input: TInput & { renderer: RendererContext }) => MaybePromise<TResult>;

export interface EventContext extends ExtensionContextBase {
  eventId: string;
  deliveryId: string;
}

export type SetupContext = ExtensionContextBase;
export type MigrationContext = ExtensionContextBase;
