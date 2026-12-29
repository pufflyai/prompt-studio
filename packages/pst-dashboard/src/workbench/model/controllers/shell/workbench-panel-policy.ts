import type { WorkbenchLayout, WorkbenchRegion } from "../../registries/layout/layout-types";
import { clampPanelSizes } from "../../registries/layout/panel-size-policy";
import { applyModePanelPolicy } from "../../registries/modes/mode-layout";
import { hasFixedMainTabs, isSingleViewPage } from "../../registries/pages/page-main";
import type { WorkbenchCore } from "../../workbench-core-types";
import { getWorkbenchPanelLayout } from "../page-runtime/workbench-layout-context";
import { resolvePanelPolicy } from "./panel-policy";

export const workbenchPanelPolicy = (
  core: WorkbenchCore,
  region: WorkbenchRegion,
  modeId = core.modes.getActiveModeId(),
  proposed = core.pages.store.getState(),
) => {
  const mode = modeId ? core.modes.getMode(modeId) : undefined;
  const state = proposed;
  const page = state.activePageId ? core.pages.getPage(state.activePageId) : undefined;
  const settings = core.layout.getRegionSettings(region, modeId);
  // Deprecated extension API: alwaysShowTabs false keeps hiding a tabbed Main header until its batched removal.
  const legacyHiddenTabs = settings?.showHeader === undefined && settings?.alwaysShowTabs === false;
  const panel = getWorkbenchPanelLayout(core, modeId, proposed).regions[region];
  const policy = resolvePanelPolicy({
    region,
    mode,
    settings,
    pageShowHeader:
      page && page.modeId === modeId
        ? page.regionSettings?.[region as "main" | "side" | "secondary"]?.showHeader
        : undefined,
    state: panel,
    legacyFloatable: core.sidePanel.canFloat(),
  });
  // Moving away the last page leaves Main available for page navigation only.
  const vacant = region === "main" && !page && !!modeId && state.activeModeId === modeId && !panel.widgets.length;
  const acceptsTabs =
    !vacant &&
    policy.acceptsTabs &&
    !(region === "main" && page?.modeId === modeId && (isSingleViewPage(page) || hasFixedMainTabs(page)));
  return {
    ...policy,
    acceptsTabs,
    showHeader:
      !vacant &&
      (region === "main" && page?.modeId === modeId
        ? policy.provided && !isSingleViewPage(page) && !legacyHiddenTabs
        : policy.showHeader),
  };
};

export const restorePanelPolicy = (core: WorkbenchCore | undefined, layout: WorkbenchLayout) => {
  if (!core || core.modes.isTransitioning()) return layout;
  const modeId = core.modes.getActiveModeId();
  const mode = modeId ? core.modes.getMode(modeId) : undefined;
  const next = applyModePanelPolicy(layout, mode, (region) => core.layout.getRegionSettings(region, modeId));
  return clampPanelSizes(next, core.layout.getRegionSize);
};
