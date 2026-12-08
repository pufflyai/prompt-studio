import { createContext, useContext } from "react";
import type { DockPosition, WorkbenchRegionId } from "./docking";

export interface WorkbenchRegionSettings {
  showHeader?: boolean;
  canOpen?: boolean;
  acceptsTabs?: boolean;
  canClose?: boolean;
  movable?: boolean;
  resizable?: boolean;
  floatable?: boolean;
  collapsible?: boolean;
}

export interface WorkbenchMode {
  canFullscreen?: boolean;
  regionSettings?: Partial<Record<WorkbenchRegionId, WorkbenchRegionSettings>>;
}

export const RegionSettingsContext = createContext<WorkbenchRegionSettings>({});

type DockId = Exclude<WorkbenchRegionId, "main">;
export const DockPositionContext = createContext<Record<DockId, DockPosition>>({
  activity: "left",
  navigation: "left",
  side: "right",
  bottom: "bottom",
});
/** The physical edge occupied by this dock, including the stacked layout. */
export const useWorkbenchDockPositions = () => useContext(DockPositionContext);
