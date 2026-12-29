import type { PageRef } from "@pstdio/sdk/extensions";
import type { WorkbenchBreadcrumbController } from "./controllers/breadcrumbs/breadcrumb-registry";
import type { WorkbenchCommandPaletteController } from "./controllers/command-palette/command-palette-controller";
import type { WorkbenchCompositionController } from "./controllers/composition/composition-controller";
import type { WorkbenchFocusController } from "./controllers/focus/focus-controller";
import type { MainFullscreenController } from "./controllers/fullscreen/main-fullscreen";
import type { WorkbenchKeyboardController } from "./controllers/keyboard/keyboard-controller";
import type {
  WorkbenchPageLocationBrowser,
  WorkbenchPageLocationController,
  WorkbenchPageLocationPersistence,
} from "./controllers/page-location/page-location-controller";
import type {
  WorkbenchPanelMenuStateController,
  WorkbenchPanelMenuStatePersistenceAdapter,
} from "./controllers/panel-menus/panel-menu-state-controller";
import type { WorkbenchViewerController } from "./controllers/resource-viewers/resource-viewers";
import type { WorkbenchShellController } from "./controllers/shell/shell-controller";
import type {
  WorkbenchSidePanelController,
  WorkbenchSidePanelMode,
} from "./controllers/side-panel/side-panel-controller";
import type { WorkbenchTerminalController } from "./controllers/terminal/terminal-controller";
import type { WorkbenchPresence } from "./presence/workbench-presence";
import type { CommandPaletteResourceRegistry } from "./registries/command-palette-resources/command-palette-resource-registry";
import type { CommandRegistry } from "./registries/commands/command-registry";
import type { KeybindingRegistry } from "./registries/keybindings/keybinding-registry";
import type {
  LayoutModel,
  LayoutPersistenceAdapter,
  WorkbenchLayout,
  WorkbenchRegion,
  WorkbenchRegionSettings,
  WorkbenchWidgetPlacement,
} from "./registries/layout/layout-model";
import type { PlacementIdentity } from "./registries/layout/placement-identity";
import type { MenuRegistry } from "./registries/menus/menu-registry";
import type { WorkbenchModePlacementRegistry } from "./registries/modes/mode-placement-registry";
import type { WorkbenchModeRegistry } from "./registries/modes/mode-registry";
import type { NavigationRegistry } from "./registries/navigation/navigation-registry";
import type { NavigationTreeRegistry } from "./registries/navigation/navigation-tree-registry";
import type { NotificationRegistry } from "./registries/notifications/notification-registry";
import type { WorkbenchOverlayRegistry } from "./registries/overlays/overlay-registry";
import type { WorkbenchPageRegistry, WorkbenchPageResourceCodec } from "./registries/pages/page-registry";
import type { WorkbenchPlaceholderRegistry } from "./registries/placeholders/placeholder-registry";
import type { WorkbenchShellPlacementRegistry } from "./registries/placements/shell-placement-registry";
import type { PreferencePersistenceAdapter, PreferenceRegistry } from "./registries/preferences/preference-registry";
import type { ControlsRendererRegistry } from "./registries/renderers/controls-renderer-registry";
import type { DataTableRendererRegistry } from "./registries/renderers/data-table-renderer-registry";
import type { FileRendererRegistry } from "./registries/renderers/file-renderer-registry";
import type { KanbanRendererRegistry } from "./registries/renderers/kanban-renderer-registry";
import type { WorkbenchRendererRegistry } from "./registries/renderers/renderer-registry";
import type {
  TreeRendererPersistenceAdapter,
  TreeRendererRegistry,
} from "./registries/renderers/tree-renderer-registry";
import type { ResourceRef, ResourceRegistry } from "./registries/resources/resource-registry";
import type { SettingsRegistry } from "./registries/settings/settings-registry";
import type {
  WorkbenchStatusBarPersistenceAdapter,
  WorkbenchStatusBarRegistry,
} from "./registries/status-bar/status-bar-registry";
import type { WorkbenchStatusRegistry } from "./registries/statuses/status-registry";
import type { FileIconThemeRegistry } from "./registries/themes/file-icon-theme-registry";
import type { ThemeRegistry } from "./registries/themes/theme-registry";
import type { WorkbenchViewMenuRegistry } from "./registries/view-menus/view-menu-registry";
import type { WorkbenchViewRegistry } from "./registries/views/view-registry";
import type { ContextKeyService } from "./shared/context/context-key-service";
import type { ContributionSource } from "./shared/contributions/metadata";
import type { Disposable } from "./shared/disposable";
import type { WorkbenchActivation } from "./workbench-activation";

export type WorkbenchLayoutModel = LayoutModel & MenuRegistry;

export type WorkbenchModuleLayoutModel = Omit<
  WorkbenchLayoutModel,
  "registerPanel" | "registerWidget" | "openPanel" | "openWidget" | "registerPlaceholder" | "registerPanelMenu"
>;

export type WorkbenchRenderers = WorkbenchRendererRegistry &
  TreeRendererRegistry &
  KanbanRendererRegistry &
  DataTableRendererRegistry &
  FileRendererRegistry &
  ControlsRendererRegistry;

export type WorkbenchTreeViews = Pick<
  TreeRendererRegistry,
  "expandSections" | "getTreeState" | "setLoading" | "setNodeExpanded" | "setSectionExpanded" | "setSelectedNode"
>;

export interface WorkbenchCoreContributionContext {
  activation: WorkbenchActivation;
  viewers: WorkbenchViewerController;
  pinPlacement(identity: PlacementIdentity, pinned?: boolean): void;
  getPanelDestinations(instanceId: string): import("./registries/layout/layout-types").WorkbenchPanelRegion[];
  movePanel(
    instanceId: string,
    region: import("./registries/layout/layout-types").WorkbenchPanelRegion,
    position?: import("./registries/layout/layout-types").WorkbenchTabPosition,
  ): void;
  resetLayout(): void;
  onDidResetLayout(listener: () => void): Disposable;
  closePlacement(identity: PlacementIdentity): void | Promise<void>;
  breadcrumbs: WorkbenchBreadcrumbController;
  commandPalette: WorkbenchCommandPaletteController;
  commandPaletteResources: CommandPaletteResourceRegistry;
  commands: CommandRegistry;
  composition: WorkbenchCompositionController;
  context: ContextKeyService;
  focus: WorkbenchFocusController;
  fullscreen: MainFullscreenController;
  keyboard: WorkbenchKeyboardController;
  keybindings: KeybindingRegistry;
  layout: WorkbenchModuleLayoutModel;
  modes: WorkbenchModeRegistry;
  modePlacements: WorkbenchModePlacementRegistry;
  shellPlacements: WorkbenchShellPlacementRegistry;
  navigation: NavigationRegistry;
  navigationTrees: NavigationTreeRegistry;
  notifications: NotificationRegistry;
  presence: WorkbenchPresence;
  overlays: WorkbenchOverlayRegistry;
  placeholders: WorkbenchPlaceholderRegistry;
  pageLocations: WorkbenchPageLocationController;
  pages: WorkbenchPageRegistry<WorkbenchWidgetPlacement>;
  panelMenuState: WorkbenchPanelMenuStateController;
  preferences: PreferenceRegistry;
  treeViews: WorkbenchTreeViews;
  resources: ResourceRegistry;
  views: WorkbenchViewRegistry;
  viewMenus: WorkbenchViewMenuRegistry;
  settings: SettingsRegistry;
  statusBar: WorkbenchStatusBarRegistry;
  statuses: WorkbenchStatusRegistry;
  shell: WorkbenchShellController;
  sidePanel: WorkbenchSidePanelController;
  terminal: WorkbenchTerminalController;
  themes: ThemeRegistry;
  fileIconThemes: FileIconThemeRegistry;
  getPrimaryResource(): ResourceRef | undefined;
  /** Resources in open tabs, including saved inactive pages and modes when persistence supports enumeration. */
  getOpenResources(): ResourceRef[];
  onDidChangePrimaryResource(listener: (resource: ResourceRef | undefined) => void): Disposable;
  getActiveResource(): ResourceRef | undefined;
  onDidChangeActiveResource(listener: (resource: ResourceRef | undefined) => void): Disposable;
  registerChildModule(module: WorkbenchModuleContribution): Disposable;
}

export interface WorkbenchSnapshot {
  layout: WorkbenchLayout;
}

export interface WorkbenchPersistenceAdapter {
  getSnapshot(scope?: string): WorkbenchSnapshot | undefined;
  setSnapshot(snapshot: WorkbenchSnapshot, scope?: string): void;
  /** Remove a saved scope and cancel its pending writes. */
  removeSnapshot?(scope?: string): void;
  listLayouts?(): { scope?: string; layout: WorkbenchLayout }[];
  onDidChangeLayout?(listener: (scope: string | undefined, layout: WorkbenchLayout | undefined) => void): () => void;
  flush?(): void;
  dispose?(): void;
}

export interface WorkbenchHost {
  /** Stable identity for this host's saved UI state. Unset preserves standalone keys. */
  storageScope?: string;
  getOpenPlacements(): WorkbenchWidgetPlacement[];
  getOpenPlacementIds(): ReadonlySet<string>;
  getSnapshot(): WorkbenchSnapshot;
  restoreSnapshot(snapshot: WorkbenchSnapshot): void;
  setPersistenceScope(scope: string | undefined, input?: { carryRegions?: readonly WorkbenchRegion[] }): void;
  getPersistenceScope(): string | undefined;
}

export interface WorkbenchCore extends WorkbenchCoreContributionContext {
  dispose(): Promise<void>;
  host: WorkbenchHost;
  layout: WorkbenchLayoutModel;
  registerModule(module: WorkbenchModuleContribution): Disposable;
  unregisterModule(moduleId: string): void;
}

export type WorkbenchModuleContext = WorkbenchCoreContributionContext;
export type WorkbenchModuleContributionContext = WorkbenchModuleContext;

export interface WorkbenchPagePersistenceScopeInput {
  currentScope?: string;
  modeId?: string;
  pageId?: string;
  projectId?: string;
  resource?: ResourceRef;
}

export interface WorkbenchPagePersistenceScope {
  scope?: string;
  carryRegions?: readonly WorkbenchRegion[];
}

export interface createWorkbenchInput {
  /** Share the host runtime cache with native query adapters. */
  queries?: import("@pstdio/sdk/extensions").ScopedQueryClient;
  /** Whether this workbench owns window effects. Defaults to true for single-workbench hosts. */
  active?: boolean;
  storageScope?: string;
  isInScope?: (resource: ResourceRef, primary: ResourceRef | undefined) => boolean;
  layoutPersistence?: LayoutPersistenceAdapter;
  pageLocationBrowser?: WorkbenchPageLocationBrowser;
  pageLocationPersistence?: WorkbenchPageLocationPersistence;
  resolvePagePersistenceScope?(input: WorkbenchPagePersistenceScopeInput): WorkbenchPagePersistenceScope;
  pageResources?: WorkbenchPageResourceCodec;
  persistence?: WorkbenchPersistenceAdapter;
  preferencePersistence?: PreferencePersistenceAdapter;
  treePersistence?: TreeRendererPersistenceAdapter;
  panelMenuStatePersistence?: WorkbenchPanelMenuStatePersistenceAdapter;
  statusBarPersistence?: WorkbenchStatusBarPersistenceAdapter;
  defaultPanelOpenByRegionId?: Partial<Record<WorkbenchRegion, boolean>>;
  /** Host-level region layout policy. The active mode's regionSettings win over it. */
  regionSettings?: Partial<Record<WorkbenchRegion, WorkbenchRegionSettings>>;
  /** Default floating policy. The active mode may override it. */
  floatingPanels?: "visible" | "hidden";
  initialSidePanelMode?: WorkbenchSidePanelMode;
  /** Project composition chooses a resource-free page. Missing choices leave an empty workbench. */
  defaultPage?: PageRef | (() => PageRef | undefined);
  /**
   * Open `href` navigation targets. Hosts route their own links in the app; the default opens a browser tab.
   * `isViewerCurrent` turns false once the calling view closes or is replaced.
   */
  openHref?(href: string, context?: { isViewerCurrent?(): boolean }): unknown;
}

type WorkbenchModuleActivationResult = Disposable | readonly Disposable[] | undefined;

export interface WorkbenchModuleContribution {
  id: string;
  source?: ContributionSource;
  ownerId?: string;
  activate(ctx: WorkbenchModuleContributionContext): WorkbenchModuleActivationResult;
}
