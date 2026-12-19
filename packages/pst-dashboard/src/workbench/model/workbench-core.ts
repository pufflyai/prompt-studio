import { type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import { defaultPageResourceCodec } from "pstdio-api-contracts";
import { createWorkbenchBreadcrumbController } from "./controllers/breadcrumbs/breadcrumb-registry";
import { createWorkbenchCommandPaletteController } from "./controllers/command-palette/command-palette-controller";
import { createPanelArrangement } from "./controllers/composition/panel-arrangement";
import { createPlacementCloseController } from "./controllers/composition/placement-close-controller";
import { createPlacementPinController } from "./controllers/composition/placement-pin-controller";
import { createLayoutResetController } from "./controllers/composition/reset-workbench-layout";
import { removeWorkbenchResource } from "./controllers/composition/resource-removal";
import { createWorkbenchFocusController } from "./controllers/focus/focus-controller";
import { createMainFullscreen, isFullscreenRegionFocusable } from "./controllers/fullscreen/main-fullscreen";
import { createActivePageLocationBrowser } from "./controllers/page-location/active-page-location-browser";
import { createMemoryWorkbenchPageLocationBrowser } from "./controllers/page-location/page-location-memory";
import { validatePageLanding } from "./controllers/page-runtime/page-panel-view";
import { createLiveWorkbenchPageRegistry } from "./controllers/page-runtime/page-runtime";
import {
  createPageStateRestorer,
  loadWorkbenchLocationLayout,
} from "./controllers/page-runtime/page-state-restoration";
import { createCoreLayoutCache } from "./controllers/page-runtime/workbench-layout-cache-input";
import {
  createPageLayoutCacheHandlers,
  createShellLayoutContext,
} from "./controllers/page-runtime/workbench-layout-context";
import { createMenuHeaderSideResolver } from "./controllers/panel-menus/menu-header-settings";
import { createWorkbenchPanelMenuStateController } from "./controllers/panel-menus/panel-menu-state-controller";
import { createResourceViewerRuntime } from "./controllers/resource-viewers/displayed-viewers";
import { createWorkbenchViewerController } from "./controllers/resource-viewers/resource-viewers";
import { createWorkbenchShellController } from "./controllers/shell/shell-controller";
import { createModeSidePanel } from "./controllers/side-panel/mode-side-panel";
import { createWorkbenchTerminalController } from "./controllers/terminal/terminal-controller";
import { createWorkbenchPresence } from "./presence/workbench-presence";
import { createCommandPaletteResourceRegistry } from "./registries/command-palette-resources/command-palette-resource-registry";
import { createCommandRegistry } from "./registries/commands/command-registry";
import { createLayoutModel } from "./registries/layout/layout-model";
import { createMenuRegistry } from "./registries/menus/menu-registry";
import { createWorkbenchModePlacementRegistry } from "./registries/modes/mode-placement-registry";
import { createWorkbenchModeRegistry } from "./registries/modes/mode-registry";
import { getWorkbenchOperations } from "./registries/mutations/operations";
import { actionErrorTarget } from "./registries/notifications/action-error-target";
import { createNotificationRegistry } from "./registries/notifications/notification-registry";
import { pageContentOwners } from "./registries/pages/page-content";
import { createWorkbenchPlaceholderRegistry } from "./registries/placeholders/placeholder-registry";
import { createWorkbenchShellPlacementRegistry } from "./registries/placements/shell-placement-registry";
import { createPreferenceRegistry } from "./registries/preferences/preference-registry";
import { createResourcePreview } from "./registries/resources/resource-preview";
import { createResourceRegistry } from "./registries/resources/resource-registry";
import { authorizeResourceReopen } from "./registries/resources/resource-reopen";
import { createSettingsRegistry } from "./registries/settings/settings-registry";
import { createStatusRegistry } from "./registries/statuses/status-registry";
import { createFileIconThemeRegistry } from "./registries/themes/file-icon-theme-registry";
import { createThemeRegistry } from "./registries/themes/theme-registry";
import { getRendererReadCache, type RendererReadRegistry } from "./registries/views/renderer-read-registry";
import { createContextKeyService } from "./shared/context/context-key-service";
import { createWorkbenchActivation } from "./workbench-activation";
import {
  activeWorkbenchResource,
  createCoreCompositionController,
  primaryWorkbenchResource,
  subscribeActiveWorkbenchResource,
  subscribePrimaryWorkbenchResource,
} from "./workbench-core-connections";
import { createCoreNavigationRegistry, revealPanelRegion } from "./workbench-core-navigation";
import { createWorkbenchNavigationTrees } from "./workbench-core-navigation-trees";
import { createTreePersistenceLifetime } from "./workbench-core-persistence";
import { createCoreRenderers } from "./workbench-core-renderers";
import { connectWorkbenchRuntime, listOpenResources } from "./workbench-core-runtime";
import type { createWorkbenchInput, WorkbenchCore } from "./workbench-core-types";
import { createCoreViews } from "./workbench-core-views";
import { createWorkbenchDisposal } from "./workbench-disposal";
import { createWorkbenchModuleRegistry } from "./workbench-module-registry";
import { createPageLocations } from "./workbench-page-locations";
import { createPagePersistenceScopeHandler } from "./workbench-page-persistence";
import { createWorkbenchQueryContext } from "./workbench-queries";
import { createWorkbenchKeyboard } from "./workbench-shortcut-actions";

export * from "./workbench-core-types";

import { layoutPanelGuards } from "./controllers/shell/layout-panel-policy";
import { requirePanelOpen } from "./controllers/shell/panel-open-policy";
import { restorePanelPolicy, workbenchPanelPolicy } from "./controllers/shell/workbench-panel-policy";
import { createWorkbenchHost } from "./workbench-core-host";

const readPanelMenuOpen = (core: WorkbenchCore | undefined, widgetId: string) =>
  core?.panelMenuState.store.getState().openByMenuId[`panel-menu:${widgetId}`];

const resourcePreviewForReads = (
  reads: RendererReadRegistry,
  operations: ReturnType<typeof getWorkbenchOperations>,
) => {
  const preview = createResourcePreview(operations);
  const cache = getRendererReadCache(reads);
  const subscription = preview.subscribeRefresh(cache.refreshResource);
  cache.onDispose(() => subscription.dispose());
  return preview;
};

const placementResources = (resolve: () => WorkbenchCore | undefined) => ({
  resourceReferenceKey: (resource: ResourceRef) =>
    resolve()?.pages.resourceReferenceKey(resource) ?? resourceKey(resource),
  authorizeResourceReopen(resource: ResourceRef) {
    const core = resolve();
    return core ? authorizeResourceReopen(core.resources, resource) : resource;
  },
});

export const createWorkbench = (input: createWorkbenchInput = {}) => {
  const queryContext = createWorkbenchQueryContext(input.queries);
  input = { ...input, queries: queryContext.queries };
  let core: WorkbenchCore;
  const activation = createWorkbenchActivation(input.active);
  const locationBrowser = createActivePageLocationBrowser(
    input.pageLocationBrowser ?? createMemoryWorkbenchPageLocationBrowser(),
    activation,
  );
  const context = createContextKeyService();
  const commands = createCommandRegistry({ context, getProjectId: () => core?.pages.store.getState().projectId });
  const treePersistence = createTreePersistenceLifetime(input.treePersistence);
  const renderers = createCoreRenderers({ ...input, treePersistence: treePersistence.adapter });

  const layoutCache = createCoreLayoutCache(input, () => core);
  const cachedInput = { ...input, persistence: undefined, layoutPersistence: layoutCache.layout };
  const getPanelMenuOpen = (widgetId: string) => readPanelMenuOpen(core, widgetId);
  const locationAwareLayout = createLayoutModel({
    getPanelMenuOpen,
    resolvePanelMenuSide: createMenuHeaderSideResolver(() => core),
    defaultRegionVisibility: {
      ...input.defaultPanelOpenByRegionId,
      side: (input.initialSidePanelMode ?? "floating") !== "closed",
    },
    ...layoutPanelGuards(() => core, input.regionSettings),
    normalizeLayout: (layout) => restorePanelPolicy(core, layout),
    getDetachedOwners: () => (core ? pageContentOwners(core.pages) : []),
    persistence: layoutCache.layout,
  });

  const { establishLocation, ...layoutModel } = locationAwareLayout;

  const layout = {
    ...layoutModel,
    ...createMenuRegistry({ commands }),
  };

  const focus = createWorkbenchFocusController({
    context,
    isRegionFocusable: (region) =>
      isFullscreenRegionFocusable(core, region) ?? layout.getLayout().regions[region].visible,
  });

  const { views, viewMenus, statusBar, overlays } = createCoreViews(input, renderers, layout);

  const modePlacements = createWorkbenchModePlacementRegistry({
    ...placementResources(() => core),
    loadLayout: (context) => layoutCache.readMode(context.projectId, context.modeId),
    validateOpen: (identity, region, options) => requirePanelOpen(core, region, { identity, ...options }),
    getProjectId: () => core?.pages.store.getState().projectId,
    views,
    viewMenus,
    getPanel: layout.getWidget,
    registerPanel: layout,
  });

  const shellPlacements = createWorkbenchShellPlacementRegistry({
    ...placementResources(() => core),
    views,
    viewMenus,
    getPanel: layout.getWidget,
    registerPanel: layout,
    activatePanel: layout.activatePanel,
    getLayout: layout.getLayout,
    getScope: layout.getPersistenceScope,
    ...createShellLayoutContext(() => core),
    validateOpen: (identity, region, options) => requirePanelOpen(core, region, { identity, ...options }),
    resolveScope: input.resolvePagePersistenceScope
      ? (context) =>
          input.resolvePagePersistenceScope!({
            ...context,
            currentScope: layout.getPersistenceScope(),
            resource: context.location?.resource,
          }).scope
      : undefined,
    loadLayout: (context) =>
      layoutCache.readMode(context.projectId, context.modeId) ??
      loadWorkbenchLocationLayout(cachedInput, { ...context, resource: context.location?.resource }, layout),
    enteredWithPersistedLayout: layout.enteredWithPersistedLayout,
    onDidChangePersistenceScope: layout.onDidChangePersistenceScope,
  });

  const navigationTrees = createWorkbenchNavigationTrees(renderers, input.queries);

  const placeholders = createWorkbenchPlaceholderRegistry({ layout, views });
  const breadcrumbs = createWorkbenchBreadcrumbController();
  const panelMenuState = createWorkbenchPanelMenuStateController({
    persistence: input.panelMenuStatePersistence,
  });

  const resources = createResourceRegistry({
    preview: resourcePreviewForReads(views.reads, getWorkbenchOperations(queryContext.queries)),
    remove: (resource, retained) => removeWorkbenchResource(core, resource, retained, layoutCache.removeResource),
    getPrimary: () => core.getPrimaryResource(),
    resolveView: views.getView,
  });

  const modes = createWorkbenchModeRegistry({
    establishLocation,
    layout,
    resolveContext: () => core,
  });

  const sidePanel = createModeSidePanel(layout, modes, input, () => core);
  const shell = createWorkbenchShellController({
    layout,
    sidePanel,
    getPolicy: (region) => workbenchPanelPolicy(core, region),
    getPanelDestinations: (instanceId) => core.getPanelDestinations(instanceId),
    onMoveSecondaryToSide: () => core.focus.setActiveRegion("side"),
  });

  const pages = createLiveWorkbenchPageRegistry({
    getPanelMenuOpen,
    ...createResourceViewerRuntime(() => core),
    ...createPageLayoutCacheHandlers(layoutCache),
    loadModeLayout: layoutCache.readMode,
    saveModeLayout: layoutCache.saveMode,
    beforeApply: createPagePersistenceScopeHandler(input, layout, panelMenuState),
    restorePageState: createPageStateRestorer(cachedInput, layoutCache.loadPageLayout, layoutCache.hasPageMain),
    validateLanding: (state, identity) => validatePageLanding(core, state, identity),

    revealRegion: (region) => revealPanelRegion(core, region),
    layout,
    modePlacements,
    modes,
    shellPlacements,
    views,
    viewMenus,
    resources: input.pageResources ?? defaultPageResourceCodec,
    overlays,
  });

  const pageLocations = createPageLocations(
    { ...input, pageLocationBrowser: locationBrowser.browser },
    pages,
    navigationTrees,
    modes,
    () => core,
  );

  const composition = createCoreCompositionController(() => core);
  const viewers = createWorkbenchViewerController(() => core);
  const modules = createWorkbenchModuleRegistry(() => core);
  const { expandSections, getTreeState, setLoading, setNodeExpanded, setSectionExpanded, setSelectedNode } = renderers;

  core = {
    activation,
    viewers: viewers.controller,
    getOpenResources: () => listOpenResources(core, layoutCache.listResources(layout.getLayout())),
    closePlacement: createPlacementCloseController(() => core),
    pinPlacement: createPlacementPinController(() => core),
    ...createPanelArrangement(() => core),
    ...createLayoutResetController(() => core),
    breadcrumbs,
    commandPalette: createWorkbenchCommandPaletteController(),
    commands,
    composition,
    context,
    focus,
    fullscreen: createMainFullscreen(() => core),
    host: { ...createWorkbenchHost(layout, layoutCache, pages.getContent), storageScope: input.storageScope },
    ...createWorkbenchKeyboard(() => core, commands, context),
    layout,
    modes,
    modePlacements,
    shellPlacements,
    notifications: createNotificationRegistry(() => actionErrorTarget({ focus, layout })),
    presence: createWorkbenchPresence(),
    overlays,
    placeholders,
    pageLocations,
    pages,
    navigation: createCoreNavigationRegistry(() => core, input.openHref),
    navigationTrees,
    panelMenuState,
    preferences: createPreferenceRegistry({ persistence: input.preferencePersistence }),
    treeViews: { expandSections, getTreeState, setLoading, setNodeExpanded, setSectionExpanded, setSelectedNode },
    commandPaletteResources: createCommandPaletteResourceRegistry(),
    resources,
    views,
    viewMenus,
    settings: createSettingsRegistry({ hasView: (viewId) => Boolean(views.getView(viewId)) }),
    statusBar,
    statuses: createStatusRegistry(),
    shell,
    sidePanel,
    terminal: createWorkbenchTerminalController(),
    themes: createThemeRegistry(),
    fileIconThemes: createFileIconThemeRegistry(),

    getActiveResource: () => activeWorkbenchResource(core),

    dispose: () => dispose(),

    onDidChangeActiveResource(listener) {
      return subscribeActiveWorkbenchResource(core, listener);
    },

    getPrimaryResource() {
      return primaryWorkbenchResource(core);
    },

    onDidChangePrimaryResource: (listener) => subscribePrimaryWorkbenchResource(core, listener),

    registerChildModule: (module) => core.registerModule(module),

    registerModule: modules.registerModule,
    unregisterModule: modules.unregisterModule,
  };

  queryContext.bind(core);
  const dispose = createWorkbenchDisposal(core, {
    queries: queryContext,
    renderers,
    stopTreePersistence: treePersistence.close,
    persistence: layoutCache.layout,
    modules,
    stopRuntime: connectWorkbenchRuntime(core, input, renderers, layoutCache),
    location: locationBrowser,
    viewers,
  });

  return core;
};
