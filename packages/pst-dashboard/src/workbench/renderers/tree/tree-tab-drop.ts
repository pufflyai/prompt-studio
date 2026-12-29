import type { NavigationTargetPage } from "@pstdio/sdk/extensions";
import type { TreeListNode } from "@pstdio/ui";
import { workbenchText } from "@/workbench/model/shared/localization";
import type { NavigationTarget, NavigationTargetPanel, WorkbenchCore } from "../../model";
import { openDroppedPage } from "../../model/controllers/composition/panel-page-drop";
import { panelResourcePageTarget } from "../../model/controllers/navigation/resource-page-tab";
import { runUserAction } from "../../model/shared/run-user-action";

type TabRegion = "side" | "secondary";

const pinnedPanelTarget = (workbench: WorkbenchCore, target: NavigationTargetPanel, region: TabRegion) => {
  const { panel } = target;
  const placement =
    panel.kind === "shell-placement"
      ? workbench.shellPlacements.getPlacement(panel.id)
      : workbench.modePlacements.getPlacement(panel);
  const { open: _open, ...destination } = target;
  return {
    ...destination,
    region,
    ...(target.resource && placement?.item.kind === "binding" ? { open: "pin" as const } : {}),
  };
};

export const treeTabTarget = (workbench: WorkbenchCore, target: NavigationTarget, region: TabRegion) => {
  if (target.kind === "panel") return pinnedPanelTarget(workbench, target, region);
  if (target.kind !== "page") return;
  const { id, extensionId } = target.page;
  const page = workbench.pages.listPages().find(({ ref }) => ref.id === id && ref.extensionId === extensionId);
  if (page?.panelView)
    return pinnedPanelTarget(workbench, { kind: "panel", panel: page.panelView, resource: target.resource }, region);
  if (
    !target.resource ||
    !page?.resource ||
    page.modeId !== workbench.modes.getActiveModeId() ||
    !workbench.shell.getPanelPolicy(region).acceptsTabs
  )
    return;
  return { ...target, region, open: "pin" as const };
};

export const openTreeTab = (workbench: WorkbenchCore, intent: NavigationTarget, region: TabRegion) => {
  const target = treeTabTarget(workbench, intent, region);
  if (target) return workbench.navigation.openTarget(target);
};

const pageInMain = ({ open: _open, region: _region, ...page }: NavigationTargetPage) => page;

/** Main shows one page, so a row dropped there opens its page. A row without one cannot go there. */
export const treePageTarget = (workbench: WorkbenchCore, intent: NavigationTarget) => {
  if (intent.kind === "panel") return panelResourcePageTarget(workbench, intent.panel, intent.resource);
  if (intent.kind === "compound") {
    if (!intent.targets.some(({ kind }) => kind === "page")) return;
    return { ...intent, targets: intent.targets.map((item) => (item.kind === "page" ? pageInMain(item) : item)) };
  }
  return intent.kind === "page" ? pageInMain(intent) : undefined;
};
const openTreePage = (workbench: WorkbenchCore, node: TreeListNode) => {
  if (node.navigationIntent?.id !== "target") return false;
  const target = treePageTarget(workbench, node.navigationIntent.payload as NavigationTarget);
  if (!target) return false;
  void runUserAction(workbench, workbenchText("openPage"), () => openDroppedPage(workbench, target));
  return true;
};

export const createTreeTabDropHandler =
  (workbench: WorkbenchCore) => (node: TreeListNode, point: { x: number; y: number }) => {
    const element = document.elementFromPoint(point.x, point.y);
    if (element?.closest("[inert]")) return false;
    const header = element?.closest("[data-workbench-panel-header]");
    // A drop on a panel's body counts as a drop on its header: Main opens the page, other panels open a tab.
    const region = header
      ? header.getAttribute("data-workbench-panel-header")
      : element
          ?.closest('[data-workbench-panel="main"], [data-workbench-panel="side"], [data-workbench-panel="secondary"]')
          ?.getAttribute("data-workbench-panel");
    if (region === "main") return openTreePage(workbench, node);
    if (region !== "side" && region !== "secondary") return false;
    if (node.navigationIntent?.id !== "target") return true;
    void runUserAction(workbench, workbenchText("openTab"), () => {
      const opening = openTreeTab(workbench, node.navigationIntent!.payload as NavigationTarget, region);
      if (opening) return opening;
      workbench.notifications.show({
        level: "info",
        title: workbenchText("pageOpensInMain"),
        message: workbenchText("selectNavigationToOpen"),
      });
    });
    return true;
  };
