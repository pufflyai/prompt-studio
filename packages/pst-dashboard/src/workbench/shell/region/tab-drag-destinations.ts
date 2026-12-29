import type { WorkbenchCore } from "../../model";
import { findPlacementByWidgetId } from "../../model/registries/layout/layout-operations";

export const tabDragDestinations = (workbench: WorkbenchCore, id: string) => {
  const fromMain =
    workbench.pages.getContent()?.widgetId === id ||
    findPlacementByWidgetId(workbench.layout.getLayout(), id)?.regionId === "main";
  return workbench
    .getPanelDestinations(id)
    .filter((region) => !fromMain || region === "main" || workbench.shell.getPanelPolicy(region).open);
};
