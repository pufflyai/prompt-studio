import type { WorkbenchCore } from "../../model";
import { useWorkbenchModeRegionSettings } from "../shared/use-workbench-mode-region-settings";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { ATTACHED_PANEL_DEFAULT_SIZE_PX } from "./panel-default-sizes";

export const useAttachedPanelSize = (workbench: WorkbenchCore) => {
  const persistedSize = useWorkbenchStore(workbench.layout.store, (state) => state.layout.regions.side.size);
  const settings = useWorkbenchModeRegionSettings(workbench, "side");
  const size = settings?.size ?? workbench.layout.getRegionSize("side");
  return {
    defaultPx: persistedSize ?? size?.defaultPx ?? ATTACHED_PANEL_DEFAULT_SIZE_PX,
    minPx: size?.minPx ?? 320,
    maxPx: size?.maxPx,
  };
};
