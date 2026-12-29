import type { PageRef } from "@pstdio/sdk/extensions";
import type { TreeListNode } from "@pstdio/ui";
import { workbenchText } from "@/workbench/model/shared/localization";
import type { NavigationTarget, NavigationTargetPanel, WorkbenchCore, WorkbenchPanelRegion } from "../../model";
import { openDroppedPage, panelResourcePageTarget } from "../../model/controllers/composition/panel-page-drop";
import { resourcePageTab } from "../../model/controllers/navigation/resource-page-tab";
import { replacedPageSlot } from "../../model/registries/modes/placement-replacement";
import { pageSlots } from "../../model/registries/pages/page-main";
import { opensTabPerResource } from "../../model/registries/placements/owned-placement-lifecycle";
import { reportUserActionError, runUserAction } from "../../model/shared/run-user-action";

const findPage = (workbench: WorkbenchCore, ref: PageRef) =>
  workbench.pages.listPages().find((page) => page.ref.id === ref.id && page.ref.extensionId === ref.extensionId);

const panelItem = (workbench: WorkbenchCore, panel: NavigationTargetPanel["panel"]) => {
  if (panel.kind === "shell-placement") return workbench.shellPlacements.getPlacement(panel.id)?.item;
  if (panel.kind === "placement") return workbench.modePlacements.getPlacement(panel)?.item;
  const page = findPage(workbench, panel.page);
  return (
    replacedPageSlot(workbench.modePlacements, panel)?.item ??
    (page && pageSlots(page).find((slot) => slot.id === panel.id)?.item)
  );
};
const panelAcceptsPin = (workbench: WorkbenchCore, panel: NavigationTargetPanel["panel"]) =>
  opensTabPerResource(panelItem(workbench, panel));
type PageState = ReturnType<WorkbenchCore["pages"]["store"]["getState"]>;
const portableDropTarget = (
  workbench: WorkbenchCore,
  target: Extract<NavigationTarget, { kind: "page" }>,
  region: WorkbenchPanelRegion,
  state: PageState | null,
) => {
  const candidate = { ...target, region, open: "pin" as const };
  return target.resource && resourcePageTab(workbench, candidate, state ?? workbench.pages.store.getState())
    ? candidate
    : undefined;
};
const mainPageTabTarget = (
  workbench: WorkbenchCore,
  target: Extract<NavigationTarget, { kind: "page" }>,
  state: PageState | null,
) => {
  const page = findPage(workbench, target.page);
  const { open: _open, region: _region, ...destination } = target;
  let acceptsPin = Boolean(state && resourcePageTab(workbench, destination, state));
  if (page?.main.kind === "view") acceptsPin ||= page.main.cardinality === "many";
  if (page?.main.kind === "panels" && typeof page.main.landing === "object")
    acceptsPin ||= panelAcceptsPin(workbench, page.main.landing);
  return { ...destination, ...(target.resource && acceptsPin ? { open: "pin" as const } : {}) };
};
const treeTabItemTarget = (
  workbench: WorkbenchCore,
  target: Exclude<NavigationTarget, { kind: "compound" }>,
  region: WorkbenchPanelRegion,
  state: PageState | null = workbench.pages.store.getState(),
  setRegion = true,
) => {
  if (target.kind === "panel") {
    const { open: _open, ...panel } = target;
    return {
      ...panel,
      ...(setRegion ? { region } : {}),
      ...(target.resource && panelAcceptsPin(workbench, target.panel) ? { open: "pin" as const } : {}),
    };
  }
  if (target.kind !== "page") return;
  if (region === "main") return mainPageTabTarget(workbench, target, state);
  const page = findPage(workbench, target.page);
  if (!page?.panelView) return portableDropTarget(workbench, target, region, state);
  return {
    kind: "panel" as const,
    panel: page.panelView,
    resource: target.resource,
    region,
    ...(target.resource && panelAcceptsPin(workbench, page.panelView) ? { open: "pin" as const } : {}),
  };
};

export const treeTabTarget = (workbench: WorkbenchCore, target: NavigationTarget, region: WorkbenchPanelRegion) => {
  if (target.kind === "panel" && region === "main") {
    // A panel row dropped on Main's tabs opens its resource page, as when it is dropped on the Main body.
    const page = panelResourcePageTarget(workbench, target.panel, target.resource);
    return page && page.kind !== "compound" ? treeTabItemTarget(workbench, page, region) : undefined;
  }
  if (target.kind !== "compound") return treeTabItemTarget(workbench, target, region);
  if (region !== "main") return;
  const state = workbench.pages.store.getState();
  const targets = [];
  for (const item of target.targets) {
    const next = treeTabItemTarget(workbench, item, region, state, false);
    if (!next) return;
    targets.push(next);
  }
  return { kind: "compound" as const, targets };
};

export const openTreeTab = (workbench: WorkbenchCore, intent: NavigationTarget, region: WorkbenchPanelRegion) => {
  const target = treeTabTarget(workbench, intent, region);
  if (target) return workbench.navigation.openTarget(target, { trayAction: "tab-drop", trayRegion: region });
};

export const treePageTarget = (workbench: WorkbenchCore, intent: NavigationTarget) => {
  if (intent.kind === "compound") {
    const targets = intent.targets.map((item) => treeTabItemTarget(workbench, item, "main", null));
    if (targets.some((item) => !item)) return;
    return { kind: "compound" as const, targets: targets.filter((item) => item !== undefined) };
  }
  if (intent.kind === "panel") return panelResourcePageTarget(workbench, intent.panel, intent.resource);
  if (intent.kind !== "page") return;
  const { open: _open, region: _region, ...page } = intent;
  return page;
};
const openTreePage = (workbench: WorkbenchCore, node: TreeListNode) => {
  if (node.navigationIntent?.id !== "target") return false;
  const target = treePageTarget(workbench, node.navigationIntent.payload as NavigationTarget);
  if (!target) return false;
  void openDroppedPage(workbench, target).catch((error) =>
    reportUserActionError(workbench, workbenchText("openPage"), error),
  );
  return true;
};

export const createTreeTabDropHandler =
  (workbench: WorkbenchCore) => (node: TreeListNode, point: { x: number; y: number }) => {
    const element = document.elementFromPoint(point.x, point.y);
    if (element?.closest("[inert]")) return false;
    const header = element?.closest("[data-workbench-panel-header], [data-workbench-tab-tray]");
    const tray = header?.getAttribute("data-workbench-tab-tray");
    // A drop on a panel's body counts as a drop on its header: Main opens the page, other panels open a tab.
    const region = header
      ? (tray ?? header.getAttribute("data-workbench-panel-header"))
      : element
          ?.closest('[data-workbench-panel="main"], [data-workbench-panel="side"], [data-workbench-panel="secondary"]')
          ?.getAttribute("data-workbench-panel");
    if (region === "main" && !tray) return openTreePage(workbench, node);
    if (region !== "main" && region !== "side" && region !== "secondary") return false;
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
