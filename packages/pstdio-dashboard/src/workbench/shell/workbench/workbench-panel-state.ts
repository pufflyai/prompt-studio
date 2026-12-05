import type { WorkbenchCore, WorkbenchRegion } from "../../model";

export const resolvePanelCollapsible = (workbench: WorkbenchCore, ...regions: WorkbenchRegion[]) =>
  regions.every((region) => workbench.layout.getRegionCollapsible(region));
