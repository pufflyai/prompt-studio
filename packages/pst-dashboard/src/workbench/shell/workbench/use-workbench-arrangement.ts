import type { WorkbenchCore } from "../../model";
import { resolveArrangement } from "../../model/registries/layout/panel-positions";
import { useTabDrag } from "../region/tab-drag-context";
import { useWorkbenchStore } from "../shared/use-workbench-store";

export const useWorkbenchArrangement = (workbench: WorkbenchCore) => {
  const saved = useWorkbenchStore(workbench.layout.store, (state) => state.layout.arrangement);
  const arrangement = resolveArrangement(saved);
  const { activePanel, panelDrop } = useTabDrag();
  if (activePanel && panelDrop) {
    if (activePanel === "main") arrangement.secondary = panelDrop === "top" ? "bottom" : "top";
    else if (activePanel === "activity") arrangement.activity = panelDrop;
    else if (activePanel !== "secondary" && (panelDrop === "left" || panelDrop === "right"))
      arrangement[activePanel] = panelDrop;
  }
  return { ...arrangement, previewingPlacement: Boolean(activePanel && panelDrop) };
};
