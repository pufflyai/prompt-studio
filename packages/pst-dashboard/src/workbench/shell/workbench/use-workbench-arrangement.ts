import type { WorkbenchCore } from "../../model";
import { resolveArrangement } from "../../model/registries/layout/panel-positions";
import { useWorkbenchStore } from "../shared/use-workbench-store";

/** Panels keep their saved place during a drag. Only a release rearranges them. */
export const useWorkbenchArrangement = (workbench: WorkbenchCore) =>
  resolveArrangement(useWorkbenchStore(workbench.layout.store, (state) => state.layout.arrangement));
