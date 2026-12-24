import type { Localizable } from "../l10n";
import type { CommandRef, ImplementedContract } from "./commands";
import type { ResourceHierarchyProvider, ResourceKindDefinition } from "./composition";
import type { CommandMiddlewareHandler, CommandRunHandler, EventContext, ExtensionContextBase } from "./context";
import type { ContributionDefinition, ResourceKindRef, ViewRef } from "./contribution-identity";
import type {
  ActivityItemContribution,
  ArtifactMountContribution,
  CliContribution,
  CommandPaletteContribution,
  CommandPaletteResourceContribution,
  ExtensionSettingsContribution,
  FileIconThemeContribution,
  KeybindingContribution,
  MenuContribution,
  ModeContribution,
  SettingsPanelContribution,
  SettingsSectionContribution,
  SkillContribution,
  TemplateContribution,
  TemplateTypeContribution,
  ThemeContribution,
} from "./contributions";
import type { EventRef } from "./events";
import type { HarnessProvider } from "./harness";
import type { JsonObject, JsonValue, MaybePromise, Struct } from "./json";
import type { PageContribution } from "./pages";
import type { ParamObjectSchema, ParamsOf } from "./params";
import type { ProcessHandle, ProcessSpawnInput } from "./process-spawn";
import type { PackageAssetDescriptor } from "./resources";
import type { StatusBarItemContribution } from "./status-bar";
import type { ExtensionStorageDeclaration } from "./storage-logs";
import type { StorageRecordIndex } from "./storage-records";
import type {
  NavigationItemContribution,
  NavigationTreeContribution,
  PlacementContribution,
  ViewContribution,
  ViewMenuContribution,
} from "./views";

/** Current host extension API version. `engines.pstdio` declares caret ranges, such as `^0.1.0`. */
// Stays on 0.x until the API is settled, so a breaking change moves the minor. The version moves at
// most one step per release; the manifest reference has the change levels.
export const EXTENSION_API_VERSION = "0.6.8";

type SchemaParams<TSchema extends ParamObjectSchema | undefined> = TSchema extends ParamObjectSchema
  ? ParamsOf<TSchema>
  : Record<string, never>;

export interface WorkspaceProviderRef {
  version: number;
  data: JsonObject;
}

export interface WorkspaceProviderCreateInput {
  operationId: string;
  projectId: string;
  workspaceId: string;
  params: JsonObject;
  /** Host-owned cancellation for the workspace creation request. */
  signal?: AbortSignal;
}

export interface WorkspaceProviderResolveInput {
  projectId: string;
  workspaceId: string;
  providerRef: WorkspaceProviderRef;
}

export interface WorkspaceProviderMutationInput extends WorkspaceProviderResolveInput {
  operationId: string;
}

export interface WorkspaceProviderMergedCheckoutInput extends WorkspaceProviderMutationInput {
  /** Recheck the recorded merge and checkout immediately before removing its backing. */
  authorizeRemoval(): Promise<{ state: "present"; ignoredPaths: string[] } | { state: "missing" }>;
}

export interface WorkspaceProviderMergedSourceInput extends WorkspaceProviderMutationInput {
  sourceBranch: string;
  sourceRevision: string;
  targetRef: string;
  mergeRevision: string;
}

export type WorkspaceProviderState =
  | "provisioning"
  | "ready"
  | "failed"
  | "cancelled"
  | "archiving"
  | "archived"
  | "deleting"
  | "provider_missing";

export type WorkspaceExecutionTarget =
  | {
      kind: "local";
      rootPath: string;
      displayPath?: string;
    }
  | {
      kind: "remote";
      providerId: string;
      providerRef: WorkspaceProviderRef;
      displayPath?: string;
    };

export interface WorkspaceCapabilities {
  files: "none" | "read" | "write";
  diff: boolean;
  merge: boolean;
  rebase: boolean;
  delete: boolean;
}

export interface WorkspaceProviderResult {
  providerRef?: WorkspaceProviderRef;
  /** Git branch exposed to host merge and diff features. Provider refs stay opaque. */
  branch?: string;
  state: WorkspaceProviderState;
  executionKind: "local" | "remote";
  executionTarget?: WorkspaceExecutionTarget;
  displayPath?: string;
  capabilities: WorkspaceCapabilities;
  error?: {
    code: string;
    message: string;
    retryable: boolean;
  };
}

/**
 * A command exposed by an extension. The `params` schema (typed via `params.*`) drives
 * the inferred shape of the second argument passed to `run`.
 */
export interface CommandStreamDeclaration<TChunk extends JsonValue = JsonValue> {
  readonly kind: "stream";
  readonly chunk?: TChunk;
}

// A collection can forget a checked command's result type. A fresh contract
// declaration still needs a concrete result before that erasure.
type DeclaredContract<P extends object, R> = 0 extends 1 & R
  ? ImplementedContract<P, never>
  : unknown extends R
    ? ImplementedContract<P, never> & { readonly result?: never }
    : ImplementedContract<P, R>;

export interface CommandDefinition<
  TSchema extends ParamObjectSchema | undefined = ParamObjectSchema | undefined,
  TResult = unknown,
  TSettings extends Record<string, unknown> = Record<string, unknown>,
  TChunk extends JsonValue = JsonValue,
> extends ContributionDefinition<"command"> {
  readonly ref: CommandRef<SchemaParams<TSchema>, TResult>;
  title: Localizable<string>;
  description?: Localizable<string>;
  params?: TSchema;
  /** @deprecated Compose Action elements in the extension surface instead. */
  menus?: readonly MenuContribution[];
  palette?: readonly CommandPaletteContribution<SchemaParams<TSchema>>[];
  cli?: true | CliContribution;
  /** Exposes this exact command and its params schema to scoped machine tokens. */
  automation?: true;
  /** The trusted workbench must confirm the command and its inputs with the signed-in owner. */
  requiresOwnerConfirmation?: true;
  /** Copy the successful string result in the dashboard. CLI/API calls still return the result without copying. */
  copyResultToClipboard?: boolean;
  /** Preview a resource rename or removal in the dashboard while this command saves. Removal asks for confirmation. */
  resourceMutation?:
    | { kind: "rename"; resourceType: string; idParam: string; labelParam: string }
    | { kind: "remove"; resourceType: string; idParam: string };
  /** Dashboard-only destructive confirmation, rendered by the host. CLI/API invocations are unchanged.
   * The host sets `confirmedParam` to true only after confirmation. Keep that parameter in the command schema.
   */
  confirmation?: {
    kind: "delete";
    confirmedParam: string;
    subjectParam?: string;
    description?: Localizable<string>;
    buttonLabel?: Localizable<string>;
  };
  /** Records CLI invocations of this command as mutations. */
  mutating?: true;
  /** Declares a read eligible to run while its webview is retained. */
  readOnly?: true;
  stream?: CommandStreamDeclaration<TChunk>;
  /**
   * Contracts this command fulfils. Other extensions find it with `ctx.commands.discover`.
   * Erased command collections accept all result types. defineCommand checks each concrete handler.
   */
  implements?: readonly DeclaredContract<SchemaParams<TSchema>, NoInfer<TResult>>[];
  // Only a heterogeneous collection has an `any` schema. Preserve each
  // command's own parameter type when checking its handler in that collection.
  run: CommandRunHandler<
    0 extends 1 & TSchema ? NonNullable<TSchema> : SchemaParams<TSchema>,
    TResult,
    TSettings,
    TChunk
  >;
}

/**
 * Middleware that runs before a command.
 */
export interface MiddlewareDefinition<TParams extends Struct = Struct, TResult = unknown>
  extends ContributionDefinition<"middleware"> {
  command: CommandRef<TParams, TResult>;
  run: CommandMiddlewareHandler<TParams>;
}

/**
 * A handler for an event.
 */
export interface HookDefinition<TPayload extends Struct = Struct> extends ContributionDefinition<"hook"> {
  event: EventRef<TPayload>;
  run(ctx: EventContext, payload: TPayload): MaybePromise<void>;
}

export type ScheduleExpression = string;

export interface ScheduleContribution<TParams extends Struct = Struct> extends ContributionDefinition<"schedule"> {
  title: Localizable<string>;
  schedule: ScheduleExpression;
  /** Without a host assignment, follow the deviceId on this extension's project record. */
  deviceRecordKey?: string;
  command: CommandRef<TParams, unknown>;
  params?: TParams;
  workspaceId?: string;
  disabled?: boolean;
}

/** Current creation choices for a provider in the invoking project. */
export interface WorkspaceProviderDiscovery {
  /** Overrides the static creation schema, including current choices and defaults. */
  params?: ParamObjectSchema;
}

export interface WorkspaceTypeProvider extends ContributionDefinition<"workspace-type"> {
  label: Localizable<string>;
  icon?: string;
  params?: ParamObjectSchema;
  /** Return null when this project has no usable environment. Omit to keep static discovery. */
  discover?(ctx: ExtensionContextBase): MaybePromise<WorkspaceProviderDiscovery | null>;
  /** Project-scoped preflight before initial allocation. Keep it read-only; enforce backing-resource invariants in create. */
  validateParams?(ctx: ExtensionContextBase, params: JsonObject): MaybePromise<void>;
  create(ctx: ExtensionContextBase, input: WorkspaceProviderCreateInput): MaybePromise<WorkspaceProviderResult>;
  resolve(ctx: ExtensionContextBase, input: WorkspaceProviderResolveInput): MaybePromise<WorkspaceProviderResult>;
  cancel?(ctx: ExtensionContextBase, input: WorkspaceProviderMutationInput): MaybePromise<WorkspaceProviderResult>;
  delete?(ctx: ExtensionContextBase, input: WorkspaceProviderMutationInput): MaybePromise<void>;
  /** Remove only the checkout using non-forced deletion. */
  removeMergedCheckout?(ctx: ExtensionContextBase, input: WorkspaceProviderMergedCheckoutInput): MaybePromise<void>;
  /** In project context after workspace archival, remove the source backing if the verified merge still owns it. */
  removeMergedSource?(ctx: ExtensionContextBase, input: WorkspaceProviderMergedSourceInput): MaybePromise<void>;
  /**
   * Runs `ctx.process.spawn` for a remote workspace. `ctx` is this provider's own context. The host
   * owns the returned handle and kills it when its caller's lifetime ends. Resolve `treeExited`
   * after the tree exits and output capture finishes or discards the remaining data. Without
   * `spawn`, starting a process on the workspace fails with `process_target_unsupported`.
   */
  spawn?(ctx: ExtensionContextBase, input: WorkspaceProviderSpawnInput): MaybePromise<ProcessHandle>;
  /**
   * Reads a text file on a remote workspace for `targetFiles.readText`. Expand `~` on the target.
   * Without this method, reads fail with `target_file_unsupported`.
   */
  readText?(ctx: ExtensionContextBase, input: WorkspaceProviderReadTextInput): MaybePromise<string>;
}

export interface WorkspaceProviderSpawnInput extends WorkspaceProviderResolveInput {
  process: ProcessSpawnInput;
  /** Aborts when the caller stops the process before the provider returns its handle. */
  signal: AbortSignal;
}

export interface WorkspaceProviderReadTextInput extends WorkspaceProviderResolveInput {
  /** Native to the target. Absolute, relative to the workspace root, or starting with `~`. */
  path: string;
}

export interface ExtensionConnectionContribution extends ContributionDefinition<"connection"> {
  /** Global connections share one host-managed credential across local projects. Defaults to project. */
  scope?: "project" | "global";
  label: Localizable<string>;
  transport: "http";
  /** A fixed server origin. Leave this unset to let users configure the endpoint. */
  baseUrl?: string;
  auth:
    | { type: "bearer" }
    | {
        type: "header";
        headerName: string;
        /** Prefix added to the credential in requests. Already-prefixed credentials are accepted. */
        valuePrefix?: string;
      };
  allowedMethods: readonly ("GET" | "POST" | "PUT" | "PATCH" | "DELETE")[];
  allowedPathPrefixes: readonly string[];
  check?: {
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    path: string;
    /** Protocol headers needed by the health endpoint, such as an API version. */
    headers?: Record<string, string>;
  };
  supportsStreaming?: boolean;
}

export interface RestOAuthConnectionAuth {
  type: "oauth";
  baseUrl: string;
  /** With device flow, authorizationEndpoint issues the device and user codes. */
  flow?: "device";
  /** Optional provider page for granting access to selected resources. */
  setupUrl?: string;
  authorizationEndpoint: string;
  issuer?: string;
  tokenEndpoint: string;
  revocationEndpoint?: string;
  clientId: string;
  scopes?: readonly string[];
}

export interface RestOAuthExtensionConnection
  extends Omit<ExtensionConnectionContribution, "scope" | "auth" | "baseUrl"> {
  scope?: "project";
  auth: RestOAuthConnectionAuth;
}

export interface McpExtensionConnection extends ContributionDefinition<"connection"> {
  label: Localizable<string>;
  transport: "mcp";
  scope?: "project";
  auth: {
    type: "oauth";
    resourceUrl: string;
    /** Declare an exact trusted origin when the authorization server is separate from the MCP server. */
    authorizationServerOrigin?: string;
    scopes?: readonly string[];
  };
  allowedTools: readonly string[];
}

export type HttpExtensionConnection = ExtensionConnectionContribution | RestOAuthExtensionConnection;
export type DeclaredExtensionConnection = HttpExtensionConnection | McpExtensionConnection;

export interface LocalExtensionSource {
  name: string;
  path: string;
  origin?: string;
  installedAt: string;
  updatedAt: string;
}

export type ExtensionLoadScope = "user" | "repo";

/** Validated panel of an extension's package.json identity fields. */
export interface PackageManifest {
  /** Extension package name. Matches `^[a-z][a-z0-9-]*$`. */
  name: string;
  /** Package version (semver). */
  version: string;
  /** Optional human-friendly name. Falls back to `name`. */
  displayName?: string;
  /** Optional package description. */
  description?: string;
  /** Publisher segment of the extension id. Matches `^[a-z][a-z0-9-]*$`. */
  publisher: string;
  /** Relative path to the contributions entry module. */
  main: string;
  /** Semver range checked against the host extension API version. */
  enginesPstdio: string;
  /** Prompt Studio-specific package metadata. */
  pstdio?: {
    /** Install/load scope. Defaults to "user" when omitted. */
    scope?: ExtensionLoadScope;
  };
  /** Derived `${publisher}.${name}`. */
  id: string;
}

/** UI surface contributions: views, typed references, and placements. */
/** The extension owns the presentation. Actions refer to local commands without changing their definitions. */
export type SurfaceElement =
  | (MenuContribution & { kind: "action"; command: CommandRef; layout: import("../view-presentation").ViewNode[] })
  | (Omit<ViewMenuContribution, "ref"> & { kind: "panel" })
  | (import("./composition").ResourceMenuSlotDefinition & { kind: "resource"; resource: ResourceKindRef });

export interface UiContributions {
  surface?: readonly SurfaceElement[];
  boardLanes?: readonly {
    target: ViewRef & { extensionId: string };
    /** Limit the lane to one column grouping on that board. */
    columnGrouping?: string;
    query: CommandRef;
    disclosure?: CommandRef;
    refreshEvents?: readonly import("./renderer-base").RendererEventReference[];
  }[];
  views?: readonly ViewContribution[];
  /** @deprecated Compose ViewPanel elements in the extension surface instead. */
  viewMenus?: readonly ViewMenuContribution[];
  placements?: readonly PlacementContribution[];
  navigationItems?: readonly NavigationItemContribution[];
  navigationTrees?: readonly NavigationTreeContribution[];
  statusBarItems?: readonly StatusBarItemContribution[];
  modes?: readonly ModeContribution[];
  pages?: readonly PageContribution[];
  resourceKinds?: readonly ResourceKindDefinition[];
  /** Supply current presentation for a resource kind. Only one enabled provider may claim each kind. */
  resourcePresentations?: readonly {
    resourceKind: ResourceKindRef;
    resolve: CommandRef;
    refreshEvents?: readonly import("./renderer-base").RendererEventReference[];
  }[];
  activityItems?: readonly ActivityItemContribution[];
  settingsSections?: readonly SettingsSectionContribution[];
  settingsPanels?: readonly SettingsPanelContribution[];
  commandPaletteResources?: readonly CommandPaletteResourceContribution[];
  keybindings?: readonly KeybindingContribution[];
}

/** Behavioural surface: commands, middleware, hooks, schedules. */
export interface BehaviourContributions {
  // biome-ignore lint/suspicious/noExplicitAny: heterogeneous command shapes
  commands?: readonly CommandDefinition<any, any, any, any>[];
  // biome-ignore lint/suspicious/noExplicitAny: heterogeneous middleware shapes
  middlewares?: readonly MiddlewareDefinition<any, any>[];
  // biome-ignore lint/suspicious/noExplicitAny: heterogeneous hook shapes
  hooks?: readonly HookDefinition<any>[];
  // biome-ignore lint/suspicious/noExplicitAny: heterogeneous schedule shapes
  schedules?: readonly ScheduleContribution<any>[];
}

/** Static asset contributions: artifact mounts, templates, skills. */
export interface AssetContributions {
  artifactMounts?: readonly ArtifactMountContribution[];
  templateTypes?: readonly TemplateTypeContribution[];
  templates?: readonly TemplateContribution[];
  skills?: readonly SkillContribution[];
  themes?: readonly ThemeContribution[];
  fileIconThemes?: readonly FileIconThemeContribution[];
  translations?: Record<string, PackageAssetDescriptor>;
  defaultLocale?: string;
}

/** Provider contributions: harnesses, workspace types. */
export interface ProviderContributions {
  connections?: readonly DeclaredExtensionConnection[];
  workspaceTypes?: readonly WorkspaceTypeProvider[];
  harnesses?: readonly HarnessProvider[];
  resourceHierarchyProviders?: readonly ResourceHierarchyProvider[];
}

/**
 * The full shape of an extension's contributions module. Identity (id, name, version,
 * description, etc.) lives in `package.json`; `defineExtension` only accepts
 * contribution surfaces.
 */
export interface ExtensionDefinition
  extends UiContributions,
    BehaviourContributions,
    AssetContributions,
    ProviderContributions {
  // biome-ignore lint/suspicious/noExplicitAny: each source retains its own inferred parameter schema
  textSources?: readonly import("./text-source").TextSourceDefinition<any>[];
  settings?: ExtensionSettingsContribution;
  /** Offered once after a new project opens, only while this extension is enabled.
   * The host owns the dialog; the view supplies self-contained content, without a nested modal.
   */
  projectSetup?: {
    view: ViewRef;
    /** Optional extension-owned boolean setting. True suppresses automatic setup. */
    hiddenSetting?: string;
  };
  /** Local record query definitions. The host registers their metadata before publishing this extension's runtime. */
  storageIndexes?: StorageRecordIndex[];
  /** Explicit collaborative text and append-only log declarations. Other record fields are plain values. */
  storage?: ExtensionStorageDeclaration;
}

export type ExtensionSourceKind = "local_path" | "git" | "registry";
