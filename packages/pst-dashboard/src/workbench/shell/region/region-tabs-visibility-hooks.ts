import { filterVisibleTabs, getTabVisibilityStore, useHostStorage, useTabVisibilityStore } from "@pstdio/ui";
import { useEffect } from "react";
import {
  getAnchorResource,
  headerTrailingMenuPath,
  type WorkbenchCore,
  type WorkbenchPanelRegion,
  type WorkbenchRegion,
  type WorkbenchWidgetPlacement,
  workbenchPanelRegions,
  workbenchRegionTabLeadingMenuPath,
} from "../../model";
import { isPlacementEligibleForRegion } from "../../model/registries/layout/panel-widget-eligibility";
import { isSingleViewPage } from "../../model/registries/pages/page-main";
import { resolveResourcePreview } from "../../model/registries/resources/resource-preview";
import { listWorkbenchMenuItemsFromState } from "../menus/menu-items";
import { useWorkbenchPanelMenus } from "../panel-menu/use-panel-menu";
import { useWorkbenchCompositionRegionPanels } from "../shared/use-workbench-composition-panels";
import { usePanelSelection, useWorkbenchStore } from "../shared/use-workbench-store";
import { suppressesSidenavTabStrip, toTabKey } from "./region-tabs-visibility";

const isWorkbenchPanelRegion = (region: WorkbenchRegion): region is WorkbenchPanelRegion =>
  workbenchPanelRegions.some((panelRegion) => panelRegion === region);

export const shouldShowRegionTabs = (placements: WorkbenchWidgetPlacement[]) => placements.length > 0;

interface WorkbenchPanelHeaderVisibility {
  hasTabs?: boolean;
  hasPanelMenus?: boolean;
  hasHeaderActions?: boolean;
}

export const shouldShowPanelHeader = (input: WorkbenchPanelHeaderVisibility) =>
  input.hasTabs === true || input.hasPanelMenus === true || input.hasHeaderActions === true;

const useRegionVisibilityStore = (workbench: WorkbenchCore, region: WorkbenchRegion, visibilityStorageKey?: string) => {
  const hostStorage = useHostStorage();
  const storageKey = visibilityStorageKey ?? `${workbench.layout.getPersistenceScope() ?? "unscoped"}/${region}`;
  const tabStore = useTabVisibilityStore(storageKey, (state) => state);
  useEffect(() => {
    const subscription = workbench.onDidResetLayout(() =>
      getTabVisibilityStore(storageKey, hostStorage).getState().reset(),
    );
    return () => subscription.dispose();
  }, [workbench, storageKey, hostStorage]);
  return tabStore;
};

export const useWorkbenchRegionTabsState = (
  workbench: WorkbenchCore,
  region: WorkbenchRegion,
  visibilityStorageKey?: string,
) => {
  const tabStore = useRegionVisibilityStore(workbench, region, visibilityStorageKey);
  // Tab labels, commands and menus need their complete inputs.
  useWorkbenchStore(workbench.resources.preview.store, (state) => state.changes);
  useWorkbenchStore(workbench.layout.menuStore, (state) => state.itemsByPath);
  const panel = isWorkbenchPanelRegion(region) ? region : undefined;
  const panels = useWorkbenchCompositionRegionPanels(workbench, panel);
  return resolveTabs(workbench, region, tabStore, panels);
};

const resolveTabs = (
  workbench: WorkbenchCore,
  region: WorkbenchRegion,
  tabStore: ReturnType<typeof useRegionVisibilityStore>,
  compositionPanels: ReturnType<typeof useWorkbenchCompositionRegionPanels>,
) => {
  const changes = workbench.resources.preview.store.getState().changes;
  const commands = workbench.commands.store.getState().commands;
  const contextValues = workbench.context.store.getState().values;
  const itemsByPath = workbench.layout.menuStore.getState().itemsByPath;
  const layoutState = workbench.layout.store.getState();
  const pageState = workbench.pages.store.getState();
  const resource = pageState.location?.resource;
  const modeId = workbench.modes.getActiveModeId();
  const panelRegion = isWorkbenchPanelRegion(region) ? region : undefined;
  const regionState = layoutState.layout.regions[region];
  const pageContent =
    region === "main" &&
    (pageState.activePageId
      ? isSingleViewPage(pageState.pages[pageState.activePageId])
      : !!pageState.activeModeId && !regionState.widgets.length);
  const subPanelPlacements = regionState.widgets.filter(
    (placement) =>
      placement.role === "sub-panel" &&
      (!placement.resource || Boolean(resolveResourcePreview(placement.resource, changes))) &&
      isPlacementEligibleForRegion(workbench, region, placement, resource, modeId),
  );
  const visibleSubPanels = filterVisibleTabs(subPanelPlacements, tabStore.tabOverrides, (placement) =>
    toTabKey(region, placement),
  );
  const visibleSubPanelIds = new Set(visibleSubPanels.map((placement) => placement.widgetId));
  const visiblePlacements = regionState.widgets.filter(
    (placement) =>
      (visibleSubPanelIds.has(placement.widgetId) || placement.role === "location") &&
      (!placement.resource || Boolean(resolveResourcePreview(placement.resource, changes))),
  );
  const leadingItems = listWorkbenchMenuItemsFromState(
    { itemsByPath, commands, contextValues },
    workbenchRegionTabLeadingMenuPath(region),
  );
  const eligibleSubPanels = compositionPanels.addable;
  const showTabs =
    !pageContent && !suppressesSidenavTabStrip(region, visiblePlacements) && shouldShowRegionTabs(visiblePlacements);
  const hasActions =
    !pageContent &&
    (leadingItems.length > 0 || (eligibleSubPanels.length > 0 && (visiblePlacements.length === 0 || showTabs)));
  const hasTrailingActions =
    region === "main" &&
    listWorkbenchMenuItemsFromState({ itemsByPath, commands, contextValues }, headerTrailingMenuPath(region), {
      resource: getAnchorResource(layoutState.layout, "primary"),
    }).length > 0;

  return {
    commands,
    regionState,
    resource,
    tabStore: { tabOverrides: tabStore.tabOverrides, toggleTab: tabStore.toggleTab, reset: tabStore.reset },
    subPanelPlacements,
    visiblePlacements,
    leadingItems,
    panelRegion,
    eligibleSubPanels,
    showTabs,
    hasActions,
    hasTrailingActions,
  };
};

export const useWorkbenchPanelRegionTabsState = (
  workbench: WorkbenchCore,
  region: WorkbenchPanelRegion,
  visibilityStorageKey?: string,
) => {
  const [left, right] = useWorkbenchPanelMenus(workbench, region);
  const hasPanelMenus = [left, right].some((menu) => menu.has && menu.collapsed);
  const tabs = useWorkbenchRegionTabsState(workbench, region, visibilityStorageKey);
  return { ...tabs, hasPanelMenus };
};

export const useWorkbenchPanelHeaderVisible = (workbench: WorkbenchCore, region: WorkbenchPanelRegion) => {
  const tabStore = useRegionVisibilityStore(workbench, region);
  const [left, right] = useWorkbenchPanelMenus(workbench, region);
  const hasPanelMenus = [left, right].some((menu) => menu.has && menu.collapsed);
  // The surrounding split layout only needs a boolean. Focus changes may
  // update command availability without changing the header footprint.
  return usePanelSelection(
    workbench,
    () => {
      const { showTabs, hasActions, hasTrailingActions } = resolveTabs(
        workbench,
        region,
        tabStore,
        workbench.composition.panelsFor(region),
      );
      return shouldShowPanelHeader({
        hasTabs: showTabs,
        hasHeaderActions: hasActions || hasTrailingActions,
        hasPanelMenus,
      });
    },
    "composition",
  );
};
