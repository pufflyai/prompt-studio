import type { WorkbenchCore } from "../../model";
import { isSingleViewPage } from "../../model/registries/pages/page-main";
import { useWorkbenchStore } from "../shared/use-workbench-store";

/** Whether the active mode shows its page's location and controls in one row. Tabbed pages keep their own header. */
export const useSingleHeader = (workbench: WorkbenchCore) => {
  const enabled = useWorkbenchStore(
    workbench.modes.store,
    (state) => state.modes[state.activeModeId ?? ""]?.singleHeader === true,
  );
  const singleView = useWorkbenchStore(workbench.pages.store, (state) =>
    isSingleViewPage(state.pages[state.activePageId ?? ""]),
  );
  return enabled && singleView;
};
