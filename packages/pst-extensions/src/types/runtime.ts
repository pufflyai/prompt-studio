import type {
  CommandPaletteContribution,
  DeclaredExtensionConnection,
  ExtensionSourceKind,
  HarnessProvider,
  JsonObject,
  Localizable,
  MenuContribution,
  ParamObjectSchema,
} from "@pstdio/sdk/extensions";
import type {
  ExtensionApiMode,
  HostCommandContext,
  HostEventContext,
  HostExtensionContext,
  HostExtensionDefinition,
  HostExtensionHandler,
  HostWorkspaceTypeProvider,
} from "pst-api-contracts/extension-host";
import type { RecordKindDeclarations, RecordReadModelBundle } from "pst-api-contracts/extension-kernel";
import type {
  RuntimeActivityItemRecord,
  RuntimeCommandPaletteResourceRecord,
  RuntimeExtensionSettingRecord,
  RuntimeFileIconThemeRecord,
  RuntimeKeybindingRecord,
  RuntimeModeRecord,
  RuntimeNavigationItemRecord,
  RuntimeNavigationTreeRecord,
  RuntimePageRecord,
  RuntimePlacementRecord,
  RuntimeResourceHierarchyProviderRecord,
  RuntimeResourceKindRecord,
  RuntimeSettingsPanelRecord,
  RuntimeSettingsSectionRecord,
  RuntimeSkillRecord,
  RuntimeStatusBarItemRecord,
  RuntimeTemplateRecord,
  RuntimeTemplateTypeRecord,
  RuntimeThemeRecord,
  RuntimeViewMenuRecord,
  RuntimeViewRecord,
} from "./runtime-ui";

export * from "./runtime-ui";

export interface NormalizedExtension {
  /** Derived `${publisher}.${name}` from the package manifest. */
  id: string;
  /** Package name from package.json. */
  name: string;
  /** Optional display name from package.json. Falls back to `name`. */
  displayName: string;
  version: string;
  description?: string;
  /** Path to the extension's package directory. */
  packagePath: string;
  /** Installed package that owns an immutable prepared copy. */
  originalPackagePath?: string;
  /** Path to the imported contributions entry file. */
  sourcePath: string;
  sourceKind: ExtensionSourceKind;
  definition: HostExtensionDefinition;
  extensionApiMode?: ExtensionApiMode;
  /** Owned normalized metadata, available only after this definition passed validation. */
  recordStorage?: { kinds: RecordKindDeclarations; readModels?: readonly RecordReadModelBundle[] };
}

export interface RuntimeCliContribution {
  extensionId: string;
  commandId: string;
  /** Package name of the owning extension; used as the CLI prefix. */
  name: string;
  /** Path segments under the extension name prefix. */
  path: string[];
  /** Joined path string for collision detection. */
  pathKey: string;
  description?: Localizable<string>;
  examples?: string[];
  hidden?: boolean;
  /** Host-generated namespace migration paths; extensions cannot declare root shortcuts. */
  deprecatedPaths?: string[][];
}

export interface RuntimeCommandRecord {
  stream?: { readonly kind: "stream" };
  id: string;
  localId: string;
  extensionId: string;
  name: string;
  sourcePath: string;
  title: Localizable<string>;
  description?: Localizable<string>;
  params: ParamObjectSchema;

  palette: CommandPaletteContribution[];
  cli?: RuntimeCliContribution;
  automation: boolean;
  copyResultToClipboard?: boolean;
  mutating: boolean;
  readOnly?: true;
  confirmation?: import("@pstdio/sdk/extensions").CommandDefinition["confirmation"];
  requiresOwnerConfirmation?: true;
  resourceMutation?: import("@pstdio/sdk/extensions").CommandDefinition["resourceMutation"];
  /** Runtime ids of the contracts this command implements and whose params check passed. */
  implements?: readonly string[];
  // biome-ignore lint/suspicious/noExplicitAny: handler invoked with extension-specific params
  run: HostExtensionHandler<HostCommandContext, any, any>;
}

export interface RuntimeConnectionRecord {
  id: string;
  localId: string;
  extensionId: string;
  name: string;
  sourcePath: string;
  contribution: DeclaredExtensionConnection;
}

export interface RuntimePrivateHandlerRecord {
  id: string;
  localId: string;
  extensionId: string;
  name: string;
  sourcePath: string;
  rendererId: string;
  rendererKind:
    | "actionBar"
    | "terminal"
    | "chat"
    | "commandPaletteResource"
    | "controls"
    | "dataTable"
    | "file"
    | "kanban"
    | "resourceList"
    | "status"
    | "tab"
    | "tree"
    | "textSource";
  operation: string;
  collectionQuery?: { mode: "paged" | "static"; maxRows?: number };
  // biome-ignore lint/suspicious/noExplicitAny: handler invoked with renderer-specific input
  handler: HostExtensionHandler<HostExtensionContext, any, any>;
}

export interface RuntimeMiddlewareRecord {
  id: string;
  localId: string;
  extensionId: string;
  name: string;
  sourcePath: string;
  commandId: string;
  // biome-ignore lint/suspicious/noExplicitAny: handler invoked with extension-specific params
  handler: HostExtensionHandler<HostCommandContext, any, import("@pstdio/sdk/extensions").CommandMiddlewareResult>;
}

export interface RuntimeHookRecord {
  id: string;
  localId: string;
  extensionId: string;
  name: string;
  sourcePath: string;
  eventId: string;
  // biome-ignore lint/suspicious/noExplicitAny: handler invoked with event-specific payload
  handler: HostExtensionHandler<HostEventContext, any, void>;
}

export interface RuntimeArtifactMount {
  id: string;
  localId: string;
  extensionId: string;
  name: string;
  sourcePath: string;
  /** Normalized path relative to <repo>/.pstdio/extension-storage/<name>/. */
  relativePath: string;
  /** Full repo-relative path (.pstdio/extension-storage/<name>/<relativePath>). */
  fullPath: string;
  label: Localizable<string>;
  /** The host watches this mount in the project's default workspace. */
  watch: boolean;
  /** Event the host emits when files in this mount change outside the mount API. */
  changedEventId: string;
}

export interface RuntimeScheduleRecord {
  id: string;
  localId: string;
  extensionId: string;
  name: string;
  sourcePath: string;
  title: Localizable<string>;
  cron: string;
  deviceRecordKey?: string;
  commandId: string;
  // biome-ignore lint/suspicious/noExplicitAny: heterogeneous schedule params
  params?: any;
  workspaceId?: string;
  disabled?: boolean;
}

export interface RuntimeHarnessRecord {
  /** Composed `${extensionId}.${localId}`. */
  id: string;
  /** Bare provider id (e.g. "claude-code"). */
  localId: string;
  extensionId: string;
  name: string;
  sourcePath: string;
  /** Installed package folder that owns the harness, also when it runs from a prepared copy. */
  packagePath?: string;
  provider: HarnessProvider;
}

export interface RuntimeWorkspaceTypeRecord {
  id: string;
  extensionId: string;
  name: string;
  sourcePath: string;
  provider: HostWorkspaceTypeProvider;
}

export interface RuntimeTranslationRecord {
  extensionId: string;
  defaultLocale: string;
  bundles: Record<string, Record<string, string>>;
}

export type ExtensionDiagnosticSeverity = "info" | "warning" | "error";

export interface ExtensionDiagnostic {
  code: string;
  severity: ExtensionDiagnosticSeverity;
  message: string;
  extensionId?: string;
  commandId?: string;
  sourcePath?: string;
  metadata?: JsonObject;
}

export interface ExtensionRuntime {
  extensions: NormalizedExtension[];
  commands: RuntimeCommandRecord[];
  /** Compatibility for legacy command declarations only. */
  actionBindings: Record<string, MenuContribution[]>;
  connections: RuntimeConnectionRecord[];
  privateHandlers: RuntimePrivateHandlerRecord[];
  middlewares: RuntimeMiddlewareRecord[];
  hooks: RuntimeHookRecord[];
  cli: RuntimeCliContribution[];
  schedules: RuntimeScheduleRecord[];
  artifactMounts: RuntimeArtifactMount[];
  modes: RuntimeModeRecord[];
  views: RuntimeViewRecord[];
  viewMenus: RuntimeViewMenuRecord[];
  placements: RuntimePlacementRecord[];
  navigationItems: RuntimeNavigationItemRecord[];
  navigationTrees: RuntimeNavigationTreeRecord[];
  pages: RuntimePageRecord[];
  statusBarItems: RuntimeStatusBarItemRecord[];
  resourceKinds: RuntimeResourceKindRecord[];
  boardLanes?: NonNullable<import("@pstdio/sdk/api").WorkbenchExtensionMetadata["boardLanes"]>;
  boardLaneCommands?: Set<string>;
  resourcePresentations?: Array<{
    extensionId: string;
    resourceKind: { extensionId: string; kind: "resource-kind"; id: string };
    resolveCommand: string;
    refreshEvents: string[];
  }>;
  resourceHierarchyProviders: RuntimeResourceHierarchyProviderRecord[];
  activityItems: RuntimeActivityItemRecord[];
  settingsSections: RuntimeSettingsSectionRecord[];
  settingsPanels: RuntimeSettingsPanelRecord[];
  commandPaletteResources: RuntimeCommandPaletteResourceRecord[];
  keybindings: RuntimeKeybindingRecord[];
  settings: RuntimeExtensionSettingRecord[];
  templateTypes: RuntimeTemplateTypeRecord[];
  templates: RuntimeTemplateRecord[];
  skills: RuntimeSkillRecord[];
  themes: RuntimeThemeRecord[];
  fileIconThemes: RuntimeFileIconThemeRecord[];
  translations: RuntimeTranslationRecord[];
  harnesses: RuntimeHarnessRecord[];
  workspaceTypes: RuntimeWorkspaceTypeRecord[];
  diagnostics: ExtensionDiagnostic[];
}
