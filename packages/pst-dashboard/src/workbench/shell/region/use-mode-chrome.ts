import type { WorkbenchCore, WorkbenchRegion } from "../../model";
import { useWorkbenchStore } from "../shared/use-workbench-store";

export const useModeChrome = (workbench: WorkbenchCore, region: WorkbenchRegion) =>
  useWorkbenchStore(workbench.modes.store, (state) => {
    const mode = state.activeModeId ? state.modes[state.activeModeId] : undefined;
    if (region !== "nav" && region !== "sidenav" && region !== "activity" && region !== "status") return undefined;
    return mode?.chrome?.[region];
  });
