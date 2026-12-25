import type { WorkbenchCore, WorkbenchRegion } from "../../model";
import { usePanelSelection } from "./use-workbench-store";

export const usePanelPolicy = (workbench: WorkbenchCore, region: WorkbenchRegion) =>
  usePanelSelection(workbench, () => workbench.shell.getPanelPolicy(region));
