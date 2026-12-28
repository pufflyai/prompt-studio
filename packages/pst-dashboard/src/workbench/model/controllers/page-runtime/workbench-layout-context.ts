import type { LayoutModel } from "../../registries/layout/layout-model-types";
import { carryWorkbenchRegionState } from "../../registries/layout/layout-scope";
import {
  createDefaultWorkbenchLayout,
  type WorkbenchLayout,
  type WorkbenchRegion,
  type WorkbenchWidgetPlacement,
} from "../../registries/layout/layout-types";
import type { WorkbenchPageRegistryStoreState } from "../../registries/pages/page-registry";
import { getWorkbenchPageRegistryInternals } from "../../registries/pages/page-registry-internals";
import { createDisposable } from "../../shared/disposable";
import type {
  createWorkbenchInput,
  WorkbenchCore,
  WorkbenchPagePersistenceScopeInput,
} from "../../workbench-core-types";
import { pageLayoutContext } from "./page-context";
import type { createWorkbenchLayoutCache } from "./workbench-layout-cache";

type State = WorkbenchPageRegistryStoreState<WorkbenchWidgetPlacement>;

export const createPageHeaderHandlers = (cache: ReturnType<typeof createWorkbenchLayoutCache>) => ({
  loadPageHeaders: (state: State) => cache.loadPageHeaders(pageLayoutContext(state)),
  savePageHeaders: (state: State, layout: WorkbenchLayout) => cache.savePageHeaders(pageLayoutContext(state), layout),
});

export const loadWorkbenchLocationLayout = (
  input: createWorkbenchInput,
  context: WorkbenchPagePersistenceScopeInput,
  liveLayout?: Pick<LayoutModel, "getLayout" | "getPersistenceScope">,
) => {
  const resolved = input.resolvePagePersistenceScope?.({
    ...context,
    currentScope: liveLayout?.getPersistenceScope() ?? context.currentScope,
  });
  const saved =
    input.persistence?.getSnapshot(resolved?.scope)?.layout ?? input.layoutPersistence?.getLayout(resolved?.scope);
  if (!liveLayout || !resolved?.carryRegions?.length) return saved;
  return carryWorkbenchRegionState(
    liveLayout.getLayout(),
    saved ?? createDefaultWorkbenchLayout(),
    resolved.carryRegions,
  );
};

const caches = new WeakMap<WorkbenchCore, ReturnType<typeof createWorkbenchLayoutCache>>();

export const captureCachedWorkbenchPlacement = (core: WorkbenchCore, region: WorkbenchRegion, widgetId: string) => {
  const cache = caches.get(core);
  if (!cache || region === "main") return;
  const pages = getWorkbenchPageRegistryInternals(core.pages);
  const scopeOf = (state: WorkbenchPageRegistryStoreState<WorkbenchWidgetPlacement>) => {
    const context = pageLayoutContext(state);
    if (context.modeId) return cache.modeScope(context.projectId, context.modeId);
  };
  const scope = scopeOf(pages.getPublishingState());
  if (!scope) return;
  return {
    getPlacement: () => cache.cachedPlacement(scope, widgetId),
    isLeavingOwner: () => scopeOf(pages.getPublishingState()) !== scope,
  };
};

/** Query the same owners that restoration uses, without publishing navigation. */
export const getWorkbenchPanelLayout = (
  core: WorkbenchCore,
  modeId = core.modes.getActiveModeId(),
  proposed?: WorkbenchPageRegistryStoreState<WorkbenchWidgetPlacement>,
) => {
  const cache = caches.get(core);
  const current = core.pages.store.getState();
  const projectId = proposed?.projectId ?? current.projectId;
  const defaults = core.layout.store.getInitialState().layout;
  return modeId && (modeId !== core.modes.getActiveModeId() || projectId !== current.projectId)
    ? (cache?.readMode(projectId, modeId) ?? defaults)
    : core.layout.getLayout();
};

export const createShellLayoutContext = (resolve: () => WorkbenchCore) => ({
  getContext() {
    const state = resolve()?.pages.store.getState();
    return state?.activeModeId ? { modeId: state.activeModeId, projectId: state.projectId } : undefined;
  },
  isChangingPage() {
    const core = resolve();
    return Boolean(
      core && getWorkbenchPageRegistryInternals(core.pages).getPublishingState() !== core.pages.store.getState(),
    );
  },
});

export const connectModeLayoutCache = (core: WorkbenchCore, cache: ReturnType<typeof createWorkbenchLayoutCache>) => {
  caches.set(core, cache);
  const save = (activatedWidgetId?: string) => {
    const state = core.pages.store.getState();
    if (state.activeModeId)
      cache.saveMode(state.projectId, state.activeModeId, core.layout.getLayout(), activatedWidgetId);
    if (state.activeModeId === core.modes.getActiveModeId())
      cache.savePageHeaders(pageLayoutContext(state), core.layout.getLayout());
  };
  const stopLayout = core.layout.store.subscribe(() => {
    // The page runtime saves the outgoing mode before publishing the incoming layout.
    if (
      !core.modes.isTransitioning() &&
      getWorkbenchPageRegistryInternals(core.pages).getPublishingState() === core.pages.store.getState()
    )
      save();
  });
  const stopPages = core.pages.store.subscribe(() => save());
  const activation = core.layout.onDidActivatePanel((panel) => save(panel.instanceId));
  const reset = core.onDidResetLayout(() => {
    const state = core.pages.store.getState();
    if (state.activeModeId) cache.clearMode(state.projectId, state.activeModeId, core.layout.getLayout());
    save();
  });
  return createDisposable(() => {
    stopLayout();
    stopPages();
    activation.dispose();
    reset.dispose();
    caches.delete(core);
  });
};
