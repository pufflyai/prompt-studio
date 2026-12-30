import type { WorkbenchCore } from "../../model";
import { useModeChrome } from "../region/use-mode-chrome";
import { useWorkbenchStore } from "../shared/use-workbench-store";

/** Whether the header names Main's page and offers its menu. A mode's own navigation and fullscreen replace both. */
export const useShowsPageLocation = (workbench: WorkbenchCore) => {
  const chrome = useModeChrome(workbench, "nav");
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  return chrome === undefined && !fullscreen;
};
