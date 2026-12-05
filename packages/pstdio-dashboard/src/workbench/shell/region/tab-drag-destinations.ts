import type { WorkbenchCore } from "../../model";
import { panelPageDropTarget } from "../../model/controllers/composition/panel-page-drop";

export const tabDragDestinations = (workbench: WorkbenchCore, id: string) => {
  const pageHeader = workbench.pages.getContent()?.widgetId === id;
  const regions = workbench
    .getPanelDestinations(id)
    .filter((region) => !pageHeader || region === "main" || workbench.shell.getPanelPolicy(region).open);
  return panelPageDropTarget(workbench, id) && !regions.includes("main") ? [...regions, "main" as const] : regions;
};
