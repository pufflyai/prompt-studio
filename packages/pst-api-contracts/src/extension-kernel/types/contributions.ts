import type { Localizable } from "../l10n";
import type { CommandRef, CommandSource } from "./commands";
import type { DockedWorkbenchRegion, ExtensionPanelRegion, RegionSize } from "./composition";
import type { RendererCallback } from "./context";
import type {
  ContributionDefinition,
  ModeRef,
  ResourceKindRef,
  SettingsSectionRef,
  SettingsSlotRef,
  ThemeRef,
  ViewRef,
} from "./contribution-identity";
import type { JsonObject, JsonValue, Struct } from "./json";
import type { NavigationTarget } from "./navigation-target";
import type { ParamOptionSource } from "./params";
import type { RendererEventReference } from "./renderer-base";
import type { PackageAssetDescriptor, ResourceRef } from "./resources";
import type { SlotRef } from "./slots";
import type { WebviewCapabilityDeclaration } from "./webview-capabilities";

export type * from "./kanban-renderer";

export interface CliContribution {
  path?: string[];
  description?: Localizable<string>;
  examples?: string[];
  hidden?: boolean;
}

export interface WhenExpression {
  mode?: ModeRef | readonly ModeRef[];
  source?: CommandSource[];
  view?: ViewRef | readonly ViewRef[];
  resourceType?: readonly ResourceKindRef[];
  metadata?: JsonObject;
}

export interface MenuContribution<TSlotContext extends Struct = Struct, TParams extends Struct = Struct> {
  slot: SlotRef<TSlotContext, "menu">;
  label?: Localizable<string>;
  group?: string;
  placement?: "first" | "default" | "last";
  icon?: string;
  when?: WhenExpression;
  /** Keep the action visible but unavailable when this condition matches its subject. */
  disabledWhen?: WhenExpression;
  disabledReason?: Localizable<string>;
  params?: Partial<TParams>;
  presentation?: "menu-item" | "button" | "icon-button";
}

export interface CommandPaletteContribution<TParams extends Struct = Struct> {
  label?: Localizable<string>;
  group?: string;
  placement?: "first" | "default" | "last";
  icon?: string;
  when?: WhenExpression;
  params?: Partial<TParams>;
}

// An icon-only action in the workbench activity rail. The host renders the rail
// natively for the declared modes; there is no webview involved.
export interface ActivityItemContribution<TParams extends Struct = Struct>
  extends ContributionDefinition<"activity-item"> {
  title: Localizable<string>;
  icon: string;
  /** Mode ids whose activity rail shows this item. */
  modes: readonly ModeRef[];
  placement?: "first" | "default" | "last";
  command: CommandRef<TParams, unknown>;
  params?: Partial<TParams>;
}

export interface ModeRegionSettings {
  /** Legacy auxiliary-panel header visibility. Main follows the page's main.presentation. */
  readonly showHeader?: boolean;
  /** Permit explicit opening/revealing independently of closing. Defaults to true. */
  readonly canOpen?: boolean;
  /** Permit hiding the panel. Individual tabs can still close. */
  readonly canClose?: boolean;
  /** Permit adding or dropping tabs. Existing tabs remain usable. */
  readonly acceptsTabs?: boolean;
  /** Permit resizing independently of visibility and tab acceptance. */
  readonly resizable?: boolean;
  /** Permit whole-panel placement changes independently of tab movement. Defaults to true. */
  readonly movable?: boolean;
  /** Side only. Overrides the mode floatingPanels setting. */
  readonly floatable?: boolean;
  /** Side only. How the panel opens in this mode. The user can still dock or float it. Defaults to attached. */
  readonly presentation?: "attached" | "floating";
  readonly size?: RegionSize;
  /** Allow dragging this region closed. Explicit hide/show is always available.
   * @deprecated For panel visibility use canOpen/canClose. Retained for menu collapse.
   */
  readonly collapsible?: boolean;
  /** @deprecated Main follows main.presentation. Auxiliary panels may use showHeader. Every visible header shows tabs. */
  readonly alwaysShowTabs?: boolean;
}

export interface ModeContribution extends ContributionDefinition<"mode"> {
  label: Localizable<string>;
  icon?: string;
  regions: readonly ExtensionPanelRegion[];
  /** Default theme for this mode. An explicit user choice for the mode takes precedence. */
  defaultTheme?: ThemeRef;
  /** Allow Main fullscreen while this mode is active. Defaults to true. */
  canFullscreen?: boolean;
  /** List a single-view page's actions in the page's menu and show its panel switches in the header that names it.
   * Tabbed pages keep their own header. Defaults to false. */
  singleHeader?: boolean;
  /** Whether side panels may float while this mode is active. Defaults to visible.
   * @deprecated Use regionSettings.side.floatable.
   */
  floatingPanels?: "visible" | "hidden";
  /** Replace host chrome with a view, or hide it with false, while the mode is active. */
  chrome?: Partial<Record<"nav" | "sidenav" | "activity" | "status", ViewRef | false>>;
  /** Region-level layout policy. The mode owns it; placements cannot set it. */
  regionSettings?: Readonly<Partial<Record<DockedWorkbenchRegion, ModeRegionSettings>>>;
}

export interface WebviewContribution {
  entry: PackageAssetDescriptor;
  title?: Localizable<string>;
  capabilities?: WebviewCapabilityDeclaration[];
}

export interface SettingsPanelContribution extends ContributionDefinition<"settings-panel"> {
  view: ViewRef;
  slot: SettingsSlotRef;
  section?: SettingsSectionRef;
  /** Own settings edited here. The host generates controls only for the remaining keys. */
  settingKeys?: readonly string[];
}

/** A named group in the settings navigation that an extension's panels can sit under. */
export interface SettingsSectionContribution extends ContributionDefinition<"settings-section"> {
  title: Localizable<string>;
  /** Display the panels in a submenu with this icon under Project or Workbench, according to panel scope. */
  submenuIcon?: string;
  /** Lower sorts first among sibling sections. */
  order?: number;
}

/**
 * Command palette resource providers contribute dynamic, searchable palette results
 * (e.g. slides in a presentation) backed by a private query callback. The host queries
 * matching providers as the user types and refreshes results when a declared event fires.
 */
export interface CommandPaletteResourceQueryParams {
  projectId?: string;
  modeId?: string;
  activeResource?: ResourceRef;
  providerId: string;
  query: string;
  limit: number;
  /** A continuation from this provider for the same query. */
  cursor?: string;
}

export type CommandPaletteResourceTarget = NavigationTarget;

export interface CommandPaletteResourceItem {
  id: string;
  label: string;
  description?: string;
  icon?: string;
  /** Live resource status, presented without changing its canonical identity. */
  indicator?: { icon: string; color?: string; label?: string };
  keywords?: string[];
  target: CommandPaletteResourceTarget;
}

export interface CommandPaletteResourceQueryResult {
  items: CommandPaletteResourceItem[];
  nextCursor?: string;
}

export interface CommandPaletteResourceContribution extends ContributionDefinition<"command-palette-resource"> {
  title: Localizable<string>;
  resourceKind?: ResourceKindRef;
  query: RendererCallback<CommandPaletteResourceQueryParams, CommandPaletteResourceQueryResult>;
  refreshEvents?: readonly RendererEventReference[];
}

export type ExtensionSettingScope = "global" | "project" | "device";
export type ExtensionSettingValueType = "boolean" | "number" | "string" | "array" | "object";

export type ExtensionSettingValueForType<TType extends ExtensionSettingValueType> = TType extends "boolean"
  ? boolean
  : TType extends "number"
    ? number
    : TType extends "string"
      ? string
      : TType extends "array"
        ? JsonValue[]
        : JsonObject;

export type ExtensionSettingProperty<TType extends ExtensionSettingValueType = ExtensionSettingValueType> = {
  [TSettingType in TType]: {
    type: TSettingType;
    scope: ExtensionSettingScope;
    default?: ExtensionSettingValueForType<TSettingType>;
    enum?: ExtensionSettingValueForType<TSettingType>[];
    /**
     * String settings only. Loads the choices from a command when the settings form
     * opens, like a command param's `options`. Saved values are not checked against it.
     */
    options?: TSettingType extends "string" ? ParamOptionSource : never;
    title?: Localizable<string>;
    description?: Localizable<string>;
  };
}[TType];

export interface ExtensionSettingsContribution<
  TProperties extends Record<string, ExtensionSettingProperty> = Record<string, ExtensionSettingProperty>,
> {
  properties: TProperties;
}

export interface ArtifactMountContribution extends ContributionDefinition<"artifact-mount"> {
  /** Relative path under .pstdio/extension-storage/<extension.name>/. */
  path: string;
  label: Localizable<string>;
  /**
   * Watch this mount in the project's default workspace. The host emits
   * `artifactChanged(mount)` when a file changes outside the mount API.
   */
  watch?: boolean;
}

export interface TemplateTypeContribution extends ContributionDefinition<"template-type"> {
  label: Localizable<string>;
  description?: Localizable<string>;
  order?: number;
  commands?: {
    list: CommandRef;
    read: CommandRef;
    save: CommandRef;
    delete: CommandRef;
  };
}

export interface TemplateContribution extends ContributionDefinition<"template"> {
  title: Localizable<string>;
  type: string;
  source: PackageAssetDescriptor;
  description?: Localizable<string>;
}

export interface PackageSkillContribution extends ContributionDefinition<"skill"> {
  title: Localizable<string>;
  source: PackageAssetDescriptor;
  description?: Localizable<string>;
  from?: never;
}

export interface RecordsSkillContribution extends ContributionDefinition<"skill"> {
  /** Read-only catalog permission for this owner's declared project kind. */
  from: { records: { kind: string } };
  title?: never;
  description?: never;
  source?: never;
}

export type SkillContribution = PackageSkillContribution | RecordsSkillContribution;

export type ThemeMode = "light" | "dark";

export interface ThemeContribution extends ContributionDefinition<"theme"> {
  title: Localizable<string>;
  source: PackageAssetDescriptor;
  format: "vscode-color-theme";
  mode?: ThemeMode;
  description?: Localizable<string>;
}

export interface FileIconThemeContribution extends ContributionDefinition<"file-icon-theme"> {
  title: Localizable<string>;
  source: PackageAssetDescriptor;
  format: "vscode-file-icon-theme";
  description?: Localizable<string>;
}

/**
 * Chord string in TanStack Hotkeys syntax (e.g. "mod+shift+p"). `mod` is
 * Cmd on macOS and Ctrl elsewhere. Parsing, validation, canonicalization,
 * and display labels are all delegated to `@tanstack/hotkeys`.
 */
export type KeybindingChord = string;
export type ShortcutLayer =
  | "view"
  | "go"
  | "create"
  | "current"
  | "settings"
  /** @deprecated Choose a shared action layer. Legacy bindings join Current view. */
  | "help"
  /** @deprecated Choose a shared action layer. Legacy bindings join Current view. */
  | "extensions";

export interface KeybindingContribution extends ContributionDefinition<"keybinding"> {
  /** A sequence relative to Leader; sharing a key opens the common action/target chooser. */
  layer?: ShortcutLayer;
  /** Resource mutations deduplicate equal resources; panel actions retain presentation identity. */
  targetScope?: "project" | "resource" | "panel";
  /** @deprecated Completed actions close shortcut mode; only tab navigation retains it until Enter. */
  sticky?: boolean;
  /** Reserve this chord for the workbench even while editing in a view. */
  allowInInputs?: boolean;
  /** Default chord. Used on every platform unless an override is provided. */
  key: KeybindingChord;
  /** macOS override. */
  mac?: KeybindingChord;
  /** Linux override. */
  linux?: KeybindingChord;
  /** Windows override. */
  win?: KeybindingChord;
  /** Action this chord executes through the shared navigation executor. */
  action: NavigationTarget;
  /** Optional gating predicate. The host evaluates it at dispatch time. */
  when?: WhenExpression;
}
