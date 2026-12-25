import type { Disposable } from "../../shared/disposable";
import { runWorkbenchEffect } from "../../shared/workbench-effect";
import {
  type WorkbenchLayout,
  type WorkbenchPanelRegion,
  type WorkbenchRegion,
  type WorkbenchRegionSettings,
  type WorkbenchWidgetPlacement,
  workbenchPanelRegions,
} from "../layout/layout-model";
import { workbenchPanelMenuRegions } from "../layout/layout-regions";
import { defaultArrangement, resolveArrangement } from "../layout/panel-positions";
import type { WorkbenchModeActivationContext, WorkbenchModeContribution } from "./mode-registry-types";

const modePanelRegions = {
  main: ["main-header", "main", ...Object.values(workbenchPanelMenuRegions.main)],
  secondary: ["secondary-header", "secondary", ...Object.values(workbenchPanelMenuRegions.secondary)],
  side: ["side-header", "side", ...Object.values(workbenchPanelMenuRegions.side)],
} as const satisfies Record<WorkbenchPanelRegion, readonly WorkbenchRegion[]>;

const allModeRegions = Object.values(modePanelRegions).flat();

export const panelsForMode = (mode: WorkbenchModeContribution) =>
  mode.panels ? [...new Set(["main" as const, ...mode.panels])] : workbenchPanelRegions;

export const getWorkbenchModePanelForRegion = (region: WorkbenchRegion) =>
  (Object.keys(modePanelRegions) as WorkbenchPanelRegion[]).find((panel) =>
    modePanelRegions[panel].some((candidate) => candidate === region),
  );

export const isWorkbenchModePanelAvailable = (
  mode: WorkbenchModeContribution | undefined,
  panel: WorkbenchPanelRegion,
) => !mode || panelsForMode(mode).includes(panel);

/** Older Project extensions can still request the former bottom tray explicitly. */
export const resolveModePanelTarget = <T extends { region?: WorkbenchPanelRegion }>(
  mode: WorkbenchModeContribution | undefined,
  target: T,
): T =>
  target.region === "secondary" && mode?.id === "project" && !isWorkbenchModePanelAvailable(mode, "secondary")
    ? { ...target, region: "side" }
    : target;

const placementById = (layout: WorkbenchLayout, widgetId: string | undefined) => {
  if (!widgetId) return undefined;
  return Object.values(layout.regions)
    .flatMap((region) => region.widgets)
    .find((placement) => placement.widgetId === widgetId);
};

const withActivePlacement = (
  layout: WorkbenchLayout,
  candidates: readonly (WorkbenchWidgetPlacement | undefined)[],
) => {
  const active = candidates.find((placement) => placement && placementById(layout, placement.widgetId));
  return {
    ...layout,
    activeWidgetId: active?.widgetId,
    activeResourceKey: active?.resourceKey,
  };
};

const clearRegions = (layout: WorkbenchLayout, regionIds: readonly WorkbenchRegion[]) => {
  if (regionIds.length === 0) return layout;
  const clearedPanels = new Set(
    (Object.keys(modePanelRegions) as WorkbenchPanelRegion[]).filter((panel) =>
      modePanelRegions[panel].some((region) => regionIds.includes(region)),
    ),
  );
  const regionsNeedClearing = regionIds.some((regionId) => {
    const region = layout.regions[regionId];
    return region.widgets.length > 0 || region.activeWidgetId !== undefined || region.visible;
  });
  const selectionsNeedClearing = Object.values(layout.locationSubPanelSelections ?? {}).some((selections) =>
    Object.keys(selections).some((panel) => clearedPanels.has(panel as WorkbenchPanelRegion)),
  );
  if (!regionsNeedClearing && !selectionsNeedClearing) return layout;

  const regions = { ...layout.regions };
  for (const regionId of regionIds) {
    regions[regionId] = { ...regions[regionId], widgets: [], activeWidgetId: undefined, visible: false };
  }
  const locationSubPanelSelections = Object.fromEntries(
    Object.entries(layout.locationSubPanelSelections ?? {}).map(([resourceKey, selections]) => [
      resourceKey,
      Object.fromEntries(
        Object.entries(selections).filter(([panel]) => !clearedPanels.has(panel as WorkbenchPanelRegion)),
      ),
    ]),
  );
  const next = { ...layout, regions };
  return {
    ...withActivePlacement(next, [placementById(next, layout.activeWidgetId)]),
    activeLocationWidgetId: placementById(next, layout.activeLocationWidgetId)?.widgetId,
    locationSubPanelSelections,
  };
};

export const applyModePanelAvailability = (layout: WorkbenchLayout, panels: readonly WorkbenchPanelRegion[]) => {
  const available = new Set(panels);
  const unavailableRegions = (Object.keys(modePanelRegions) as WorkbenchPanelRegion[])
    .filter((panel) => !available.has(panel))
    .flatMap((panel) => modePanelRegions[panel]);
  return clearRegions(layout, unavailableRegions);
};

// Availability and close permissions constrain restored layouts as well as commands.
export const applyModePanelPolicy = (
  layout: WorkbenchLayout,
  mode: WorkbenchModeContribution | undefined,
  getSettings: (region: WorkbenchRegion) => WorkbenchRegionSettings | undefined,
) => {
  let next = mode ? applyModePanelAvailability(layout, panelsForMode(mode)) : layout;
  for (const region of ["side", "secondary"] as const) {
    if (
      isWorkbenchModePanelAvailable(mode, region) &&
      getSettings(region)?.canClose === false &&
      !next.regions[region].visible
    ) {
      next = { ...next, regions: { ...next.regions, [region]: { ...next.regions[region], visible: true } } };
    }
  }
  if (!next.arrangement) return next;
  const arrangement = resolveArrangement(next.arrangement);
  for (const region of ["side", "sidenav", "secondary", "activity"] as const) {
    if (getSettings(region)?.movable === false || (region === "secondary" && getSettings("main")?.movable === false))
      Object.assign(arrangement, { [region]: defaultArrangement[region] });
    if ((region === "side" || region === "sidenav") && getSettings(region)?.movable === false)
      arrangement.outer = defaultArrangement.outer;
  }
  const unchanged = (Object.keys(arrangement) as (keyof typeof arrangement)[]).every(
    (region) => arrangement[region] === next.arrangement?.[region],
  );
  return unchanged ? next : { ...next, arrangement };
};

export const restoreUnscopedModeLayout = (
  current: WorkbenchLayout,
  saved: WorkbenchLayout | undefined,
  panels: readonly WorkbenchPanelRegion[],
  defaults: WorkbenchLayout,
) => {
  if (!saved) {
    const cleared = clearRegions(current, allModeRegions);
    const regions = { ...cleared.regions };
    for (const regionId of allModeRegions) regions[regionId] = defaults.regions[regionId];
    return applyModePanelAvailability({ ...cleared, arrangement: defaults.arrangement, regions }, panels);
  }

  const regions = { ...current.regions };
  for (const regionId of allModeRegions) regions[regionId] = saved.regions[regionId];
  const merged = applyModePanelAvailability({ ...current, arrangement: saved.arrangement, regions }, panels);
  const savedActive = placementById(merged, saved.activeWidgetId);
  const currentActive = placementById(merged, current.activeWidgetId);
  return {
    ...withActivePlacement(merged, [savedActive, currentActive]),
    activeLocationWidgetId:
      placementById(merged, saved.activeLocationWidgetId)?.widgetId ??
      placementById(merged, current.activeLocationWidgetId)?.widgetId,
    locationSubPanelSelections: saved.locationSubPanelSelections,
  };
};

export const disposeReverse = (disposables: readonly Disposable[]) => {
  for (let index = disposables.length - 1; index >= 0; index -= 1) {
    runWorkbenchEffect("mode disposal", () => disposables[index]?.dispose());
  }
};

export const restoreModeLayout = (context: WorkbenchModeActivationContext, layout: WorkbenchLayout) => {
  if (layout !== context.layout.getLayout()) context.layout.restoreLayout(layout);
};
