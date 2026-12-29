import { contributionRefId } from "@pstdio/sdk/extensions";
import { defaultPageResourceCodec } from "pst-api-contracts";
import type { LayoutModel, WorkbenchRegion } from "../../registries/layout/layout-model";
import type { WorkbenchLayout, WorkbenchWidgetPlacement } from "../../registries/layout/layout-types";
import {
  applyOwnedWidgetLayoutReconciliation,
  reconcileOwnedWidgetLayout,
} from "../../registries/layout/owned-placement-layout";
import { clampPanelSizes } from "../../registries/layout/panel-size-policy";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import { applyModePanelPolicy } from "../../registries/modes/mode-layout";
import type { WorkbenchModePlacementRegistry } from "../../registries/modes/mode-placement-registry";
import type { WorkbenchModeRegistry } from "../../registries/modes/mode-registry";
import { activateWorkbenchPageMode } from "../../registries/modes/mode-registry-internals";
import type { WorkbenchOverlayRegistry } from "../../registries/overlays/overlay-registry";
import { resolvePageContent } from "../../registries/pages/page-content";
import {
  createWorkbenchPageRegistry,
  type WorkbenchPageContribution,
  type WorkbenchPageRegistry,
  type WorkbenchPageRegistryStoreState,
  type WorkbenchPageResourceCodec,
} from "../../registries/pages/page-registry";
import { getWorkbenchPageRegistryInternals } from "../../registries/pages/page-registry-internals";
import { createOwnedPlacementState } from "../../registries/placements/owned-placement-lifecycle";
import { getOwnedPlacementPreparation } from "../../registries/placements/owned-placement-preparation";
import type { WorkbenchShellPlacementRegistry } from "../../registries/placements/shell-placement-registry";
import type { WorkbenchViewMenuRegistry } from "../../registries/view-menus/view-menu-registry";
import { pageContentContributionId, registerWorkbenchViewPlacement } from "../../registries/views/view-placement";
import type { WorkbenchViewRegistry } from "../../registries/views/view-registry";
import { createDisposable, type Disposable } from "../../shared/disposable";
import { registerPageDialog } from "../navigation/page-dialog";
import { restoreModePanelLayout } from "./mode-panel-layout";
import { pageContextChanged } from "./page-context";
import { closeDepartingPagePreviews, departingPagePreviews } from "./page-preview-lifetime";
import { ownWorkbenchPageRuntime } from "./page-runtime-lifetime";
import { toWidgetPlacement } from "./page-view-instance";
import { registerPortablePagePanel } from "./portable-page-panel";
import { syncOwnedPanelMenus } from "./sync-owned-panel-menus";
import { connectTrayPreviewRemoval } from "./tray-preview-removal";
import { retainTrayPreviews } from "./tray-preview-retention";

type State = WorkbenchPageRegistryStoreState<WorkbenchWidgetPlacement>;

export interface ConnectWorkbenchPageRuntimeInput {
  getPanelMenuOpen?(widgetId: string): boolean | undefined;
  loadPageHeaders?(state: State): WorkbenchLayout | undefined;
  savePageHeaders?(state: State, layout: WorkbenchLayout): void;
  loadModeLayout?(projectId: string | undefined, modeId: string): WorkbenchLayout | undefined;
  saveModeLayout?(projectId: string | undefined, modeId: string, layout: WorkbenchLayout): void;
  beforeApply?(state: State): void;
  revealRegion?(region: WorkbenchRegion): void;
  layout: LayoutModel;
  modes: WorkbenchModeRegistry;
  registry: WorkbenchPageRegistry<WorkbenchWidgetPlacement>;
}

// Main shows the page directly. The layout holds only the tabs that belong to the shell or a mode.
const tabPlacements = (placements: State["placements"]) =>
  placements.filter((placement) => placement.identity.kind !== "page");

const revealPlacements = (
  input: ConnectWorkbenchPageRuntimeInput,
  layout: WorkbenchLayout,
  placements: State["placements"],
) => {
  for (const placement of placements) {
    const key = placementIdentityKey(placement.identity);
    const region = Object.values(layout.regions).find((region) =>
      region.widgets.some(
        (widget) => widget.placementIdentity && placementIdentityKey(widget.placementIdentity) === key,
      ),
    );
    if (region) input.revealRegion?.(region.id);
  }
};

const applyPageState = (
  input: ConnectWorkbenchPageRuntimeInput,
  state: State,
  source: "transition" | "scope-restore",
  storeBeforeTransition = input.registry.store.getState(),
) => {
  const previousScope = input.layout.getPersistenceScope();
  const previous = input.registry.store.getState();
  // Before the first page, the user may already have changed the current
  // project's panel chrome. Those choices initialize its first mode.
  const defaultLayout = !previous.activeModeId ? input.layout.getLayout() : input.layout.store.getInitialState().layout;
  const modeChanged = previous.activeModeId !== state.activeModeId || previous.projectId !== state.projectId;
  const pageChanged = pageContextChanged(state, previous);
  const modeLayout = state.activeModeId ? input.loadModeLayout?.(state.projectId, state.activeModeId) : undefined;
  const headers = input.loadPageHeaders?.(state);
  const restoresMode = Boolean(
    previous.activeModeId && previous.projectId === state.projectId && modeChanged && modeLayout,
  );
  if (source === "transition") {
    if (modeChanged && previous.activeModeId)
      input.saveModeLayout?.(previous.projectId, previous.activeModeId, input.layout.getLayout());
    for (const preview of departingPagePreviews(state, previous, input.layout.getLayout()))
      input.layout.removeWidgetPlacement(preview.widgetId);
    if (pageChanged) input.savePageHeaders?.(previous, input.layout.getLayout());
  }
  activateWorkbenchPageMode(input.modes, state.activeModeId, () => {
    // Scope listeners must apply the destination mode's panel policy to its saved layout.
    if (source === "transition") input.beforeApply?.(state);
    // Mode listeners may open or close mode/shell placements after the mode is
    // published. Reconcile the latest registry state so this transition cannot
    // overwrite those declarative changes with the snapshot that began it.
    const stored = input.registry.store.getState();
    const latest = stored === storeBeforeTransition ? state : stored;
    const restoresLayout =
      modeChanged || pageChanged || source === "scope-restore" || input.layout.getPersistenceScope() !== previousScope;
    const requested = latest.reconciliation.activate.length ? latest : state;
    const activation = restoresMode ? [] : tabPlacements(requested.reconciliation.activate);
    const reconciled = {
      layout: restoresLayout
        ? restoreModePanelLayout(input.layout.getLayout(), modeLayout, defaultLayout, headers)
        : input.layout.getLayout(),
      modeLayout,
      placements: tabPlacements(latest.placements),
      activate: activation.map((placement) => placement.identity),
      destinations: source === "transition" ? latest.reconciliation.destinations : undefined,
    };
    // A restored cache needs the complete owned set; a delta belongs to the previous scope.
    const layout = restoresLayout
      ? reconcileOwnedWidgetLayout(reconciled)
      : applyOwnedWidgetLayoutReconciliation({
          ...reconciled,
          remove: latest.reconciliation.remove.map((placement) => placement.identity),
        });
    const mode = latest.activeModeId ? input.modes.getMode(latest.activeModeId) : undefined;
    const availableLayout = applyModePanelPolicy(layout, mode, (region) =>
      input.layout.getRegionSettings(region, mode?.id),
    );
    input.layout.restoreLayout(clampPanelSizes(availableLayout, input.layout.getRegionSize));
    syncOwnedPanelMenus(input.layout, resolvePageContent(latest), input.getPanelMenuOpen);
    if (source === "transition") revealPlacements(input, layout, activation);
  });
  return restoresMode ? ("restore-mode" as const) : ("open-page" as const);
};

const normalizePageState = (input: ConnectWorkbenchPageRuntimeInput, state: State) => {
  const previous = input.registry.store.getState();
  const layout = input.layout.getLayout();
  return retainTrayPreviews(
    closeDepartingPagePreviews(state, previous, layout),
    previous,
    layout,
    state.activeModeId ? input.loadModeLayout?.(state.projectId, state.activeModeId) : undefined,
  );
};

export const connectWorkbenchPageRuntime = (input: ConnectWorkbenchPageRuntimeInput) => {
  let applyingTransition = false;
  const runtime = getWorkbenchPageRegistryInternals(input.registry).connectRuntime(
    (state) => {
      const storeBeforeTransition = input.registry.store.getState();
      applyingTransition = true;
      try {
        return applyPageState(input, state, "transition", storeBeforeTransition);
      } finally {
        applyingTransition = false;
      }
    },
    (state) => normalizePageState(input, state),
  );
  const removedPreviews = connectTrayPreviewRemoval(input, () => applyingTransition);
  const scope = input.layout.onDidChangePersistenceScope(() => {
    const state = input.registry.store.getState();
    if (!applyingTransition && state.activeModeId) applyPageState(input, state, "scope-restore");
  });
  return createDisposable(() => {
    scope.dispose();
    removedPreviews();
    runtime.dispose();
  });
};

export interface CreateLiveWorkbenchPageRegistryInput extends Omit<ConnectWorkbenchPageRuntimeInput, "registry"> {
  modePlacements: WorkbenchModePlacementRegistry;
  shellPlacements: WorkbenchShellPlacementRegistry;
  resources?: WorkbenchPageResourceCodec;
  views: WorkbenchViewRegistry;
  viewMenus?: WorkbenchViewMenuRegistry;
  overlays?: WorkbenchOverlayRegistry;
}

const registerPageContent = (input: CreateLiveWorkbenchPageRegistryInput, page: WorkbenchPageContribution) => {
  if (!page.view) return createDisposable(() => {});
  const registrations: (Disposable | undefined)[] = [];
  const dispose = () => {
    for (const registration of registrations.reverse()) registration?.dispose();
  };
  try {
    registrations.push(registerPortablePagePanel(page, input.modePlacements));
    registrations.push(
      registerWorkbenchViewPlacement(
        input.layout,
        input.views,
        {
          id: pageContentContributionId(page.id),
          viewId: contributionRefId(page.view),
          region: "main",
          role: "location",
          singleton: true,
          closable: false,
          tab: page.tab,
        },
        input.viewMenus,
      ),
    );
    if (input.overlays) registrations.push(registerPageDialog(page, input.overlays));
  } catch (error) {
    dispose();
    throw error;
  }
  return createDisposable(dispose);
};

export const createLiveWorkbenchPageRegistry = (input: CreateLiveWorkbenchPageRegistryInput) => {
  const registry = createWorkbenchPageRegistry<WorkbenchWidgetPlacement>({
    validateMode: (modeId) => {
      if (!input.modes.getMode(modeId)) throw new Error(`Workbench mode not registered: ${modeId}`);
    },
    resolveShellPlacements: (context) => input.shellPlacements.resolvePlacements(context),
    resolveModePlacements: (modeId, location, projectId, pageId) =>
      input.modePlacements.resolvePlacements(modeId, projectId ? { modeId, location, projectId, pageId } : undefined),
    resolvePagePlacement: (placement) => toWidgetPlacement(placement, input.layout, input.views),
    resources: input.resources ?? defaultPageResourceCodec,
    valuesEqual: (left, right) => JSON.stringify(left) === JSON.stringify(right),
    registerPagePlacements: (page) => registerPageContent(input, page),
  });
  const modePlacements = getOwnedPlacementPreparation(input.modePlacements);
  const shellPlacements = getOwnedPlacementPreparation(input.shellPlacements);
  const runtime = connectWorkbenchPageRuntime({
    ...input,
    registry,
    beforeApply: (state) => {
      const projectChanged = state.projectId !== registry.store.getState().projectId;
      if (projectChanged)
        for (const placement of input.layout.getLayout().regions.overlay.widgets)
          if (placement.pageContext) input.layout.closePanel(placement.widgetId);
      input.beforeApply?.(state);
      const widgets = state.placements.map((placement) => ({
        ...placement.value,
        placementIdentity: placement.identity,
      }));
      shellPlacements.apply(shellPlacements.adopt!(state.activeModeId ?? "", widgets));
      if (projectChanged) modePlacements.apply(createOwnedPlacementState());
      if (state.activeModeId) modePlacements.apply(modePlacements.adopt!(state.activeModeId, widgets));
    },
  });
  const mode = modePlacements.connectRuntime((destination) =>
    getWorkbenchPageRegistryInternals(registry).refreshModePlacements(destination),
  );
  const shell = shellPlacements.connectRuntime((destination) =>
    getWorkbenchPageRegistryInternals(registry).refreshShellPlacements(destination),
  );
  ownWorkbenchPageRuntime(registry, [runtime, mode, shell]);
  return registry;
};
