import { getActivePlacement } from "../../registries/layout/layout-operations";
import type { WorkbenchPanelRegion } from "../../registries/layout/layout-types";
import { isPlacementEligibleForRegion } from "../../registries/layout/panel-widget-eligibility";
import type { WorkbenchCore } from "../../workbench-core-types";
import { isFullscreenRegionFocusable } from "../fullscreen/main-fullscreen";

export const presentedWidgetId = (core: WorkbenchCore, region: WorkbenchPanelRegion) => {
  const open = isFullscreenRegionFocusable(core, region) ?? core.shell.getPanelPolicy(region).open;
  if (!core.activation.isActive() || !open) return;
  const content = region === "main" && core.pages.getContent();
  if (content) return content.widgetId;
  const panel = core.layout.getLayout().regions[region];
  const widgets = panel.widgets.filter((placement) => isPlacementEligibleForRegion(core, region, placement));
  return getActivePlacement({ ...panel, widgets })?.widgetId;
};
