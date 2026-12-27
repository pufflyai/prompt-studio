import type { WorkbenchCore } from "../../model";
import { useStatusBarVisibility } from "./use-status-bar-visibility";
import { useWorkbenchRegionContent } from "./use-workbench-region-content";

export const useWorkbenchLayoutFlags = (workbench: WorkbenchCore) => {
  return {
    hasNavWidgets: useWorkbenchRegionContent(workbench, "nav"),
    hasActivityBarWidgets: useWorkbenchRegionContent(workbench, "activity"),
    hasSidenavWidgets: useWorkbenchRegionContent(workbench, "sidenav"),
    hasSideHeaderWidgets: useWorkbenchRegionContent(workbench, "side-header"),
    ...useStatusBarVisibility(workbench),
  };
};
