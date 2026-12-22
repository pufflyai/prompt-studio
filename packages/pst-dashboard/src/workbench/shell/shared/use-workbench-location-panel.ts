import { getActiveWorkbenchLocationPanel, type WorkbenchCore, type WorkbenchPanelRegion } from "../../model";
import { resolvePageContent } from "../../model/registries/pages/page-content";
import { resolveWorkbenchActivePanel } from "./use-workbench-active-panel";
import { usePanelSelection } from "./use-workbench-store";

/** Tabless page content is Main's location even though it lives outside the tab layout. */
export const resolveWorkbenchLocationPanel = (workbench: WorkbenchCore, panel: WorkbenchPanelRegion | undefined) => {
  const locationPanel = getActiveWorkbenchLocationPanel(workbench.layout.store.getState().layout);
  const pageContent = panel === "main" ? resolvePageContent(workbench.pages.store.getState()) : undefined;
  const selected = resolveWorkbenchActivePanel(workbench, panel ?? "main");
  return pageContent ?? (selected?.role === "sub-panel" ? locationPanel : selected) ?? locationPanel;
};

export const useWorkbenchLocationPanel = (workbench: WorkbenchCore, panel: WorkbenchPanelRegion | undefined) =>
  usePanelSelection(workbench, () => resolveWorkbenchLocationPanel(workbench, panel));
