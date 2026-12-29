import type { WorkbenchLayout } from "../../registries/layout/layout-types";
import { getWorkbenchModePanelForRegion } from "../../registries/modes/mode-layout";

export const restoreModePanelLayout = (
  layout: WorkbenchLayout,
  saved: WorkbenchLayout | undefined,
  defaults: WorkbenchLayout,
  headers?: WorkbenchLayout,
) => {
  const regions = { ...layout.regions };
  const savedIds = new Set(
    Object.values(saved?.regions ?? {}).flatMap((region) => region.widgets.map((widget) => widget.widgetId)),
  );
  for (const region of Object.values(layout.regions)) {
    if (!getWorkbenchModePanelForRegion(region.id)) continue;
    const restored = saved?.regions[region.id] ?? defaults.regions[region.id];
    regions[region.id] = {
      ...restored,
      headerVisible: headers?.regions[region.id].headerVisible,
      widgets: saved?.regions[region.id].widgets ?? [],
      activeWidgetId: restored.activeWidgetId ?? region.activeWidgetId,
    };
  }
  return {
    ...layout,
    arrangement: saved?.arrangement ?? defaults.arrangement,
    regions,
    activeWidgetId:
      saved?.activeWidgetId && savedIds.has(saved.activeWidgetId) ? saved.activeWidgetId : layout.activeWidgetId,
    activeLocationWidgetId:
      saved?.activeLocationWidgetId && savedIds.has(saved.activeLocationWidgetId)
        ? saved.activeLocationWidgetId
        : layout.activeLocationWidgetId,
  };
};
