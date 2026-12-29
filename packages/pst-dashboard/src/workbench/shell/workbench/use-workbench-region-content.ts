import {
  getActiveWorkbenchLocationPanel,
  getWorkbenchModePanelForRegion,
  isWorkbenchModePanelAvailable,
  isWorkbenchPanelPlacementVisible,
  matchesWorkbenchModeEligibility,
  type WorkbenchCore,
  type WorkbenchRegion,
} from "../../model";
import { resolvePageContent } from "../../model/registries/pages/page-content";
import { useModeChrome } from "../region/use-mode-chrome";
import { usePanelSelection } from "../shared/use-workbench-store";

interface WorkbenchRegionContentOptions {
  locationScoped?: boolean;
}

export const useWorkbenchRegionContent = (
  workbench: WorkbenchCore,
  region: WorkbenchRegion,
  options: WorkbenchRegionContentOptions = {},
) => {
  const chrome = useModeChrome(workbench, region);
  return usePanelSelection(workbench, () => {
    const state = workbench.layout.store.getState();
    const modeId = workbench.modes.getActiveModeId();
    const pages = workbench.pages.store.getState();
    const resource = pages.location?.resource;
    const page = pages.pages[pages.activePageId ?? ""];
    const hasPageContent = region === "main" && Boolean(resolvePageContent(pages) || page?.main.empty);
    const modePanel = getWorkbenchModePanelForRegion(region);
    const panelAvailable =
      !modePanel || isWorkbenchModePanelAvailable(modeId ? workbench.modes.getMode(modeId) : undefined, modePanel);

    if (chrome !== undefined) return chrome !== false;
    if (!panelAvailable) return false;
    if (hasPageContent) return true;
    if (state.placeholders[region]) return true;
    if (!options.locationScoped) return state.layout.regions[region].widgets.length > 0;

    return state.layout.regions[region].widgets.some((placement) => {
      const widget = state.widgets[placement.contributionId];
      if (!widget) return false;
      return region === "side"
        ? matchesWorkbenchModeEligibility(widget, modeId)
        : isWorkbenchPanelPlacementVisible(widget, resource, modeId, placement, {
            location: getActiveWorkbenchLocationPanel(state.layout),
          });
    });
  });
};
