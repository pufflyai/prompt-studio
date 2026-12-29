import type { WorkbenchCore } from "../../model";
import { useWorkbenchStore } from "../shared/use-workbench-store";

/** Whether the active mode shows its page's location and controls in one row. */
export const useSingleHeader = (workbench: WorkbenchCore) => {
  const enabled = useWorkbenchStore(
    workbench.modes.store,
    (state) => state.modes[state.activeModeId ?? ""]?.singleHeader === true,
  );
  const hasPage = useWorkbenchStore(workbench.pages.store, (state) =>
    Boolean(state.pages[state.activePageId ?? ""]?.view),
  );
  return enabled && hasPage;
};
