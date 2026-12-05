import type { WorkbenchCore } from "../../model";
import { resolveArrangement } from "../../model/registries/layout/panel-positions";
import { useWorkbenchStore } from "../shared/use-workbench-store";

export const useWorkbenchArrangement = (workbench: WorkbenchCore) => {
  const saved = useWorkbenchStore(workbench.layout.store, (state) => state.layout.arrangement);
  return resolveArrangement(saved);
};
