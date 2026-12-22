import type { PageRef } from "@pstdio/sdk/extensions";
import type { TreeListNode, TreeListSection } from "@pstdio/ui";
import { workbenchText } from "@/workbench/model/shared/localization";
import type { NavigationTarget, NavigationTargetPanel, WorkbenchCore, WorkbenchPanelRegion } from "../../model";
import { openDroppedPage, panelResourcePageTarget } from "../../model/controllers/composition/panel-page-drop";
import { resourcePageTab } from "../../model/controllers/navigation/resource-page-tab";
import { replacedPageSlot } from "../../model/registries/modes/placement-replacement";
import { pageSlots } from "../../model/registries/pages/page-main";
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
const panelAcceptsPin = (workbench: WorkbenchCore, panel: NavigationTargetPanel["panel"]) => {
  const item = panelItem(workbench, panel);
  return item?.kind === "binding" && item.binding.cardinality === "many";
};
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
  const page = findPage(workbench, target.page);
  if (region === "main") {
    const { open: _open, region: _region, ...destination } = target;
    let acceptsPin = Boolean(state && resourcePageTab(workbench, destination, state));
    if (page?.main.kind === "view") acceptsPin ||= page.main.cardinality === "many";
    if (page?.main.kind === "panels" && typeof page.main.landing === "object")
      acceptsPin ||= panelAcceptsPin(workbench, page.main.landing);
    return { ...destination, ...(target.resource && acceptsPin ? { open: "pin" as const } : {}) };
  }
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
    const region = tray ?? header?.getAttribute("data-workbench-panel-header");
    if ((region === "main" && !tray) || (!header && element?.closest('[data-workbench-panel="main"]'))) {
      return openTreePage(workbench, node);
    }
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

// Trees with an extension move handler use native drag for row previews and persistence.
// Accept their resource drops outside the tree without starting a competing sortable drag.
export const startWidgetTreeDrag =
  (workbench: WorkbenchCore, sections: TreeListSection[]) => (event: React.DragEvent<HTMLElement>) => {
    const tree = event.currentTarget;
    const id = (event.target as Element)
      .querySelector("[data-tree-list-node-id]")
      ?.getAttribute("data-tree-list-node-id");
    const node = sections.flatMap((section) => section.nodes).find((row) => row.id === id);
    if (!node?.canReorder || !node.canDrag) return;
    const doc = tree.ownerDocument;
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    // Webviews otherwise receive the drop in their own document.
    doc.documentElement.setAttribute("data-widget-resource-drag", "");
    controller.signal.addEventListener("abort", () => doc.documentElement.removeAttribute("data-widget-resource-drag"));
    const end = () => controller.abort();
    doc.addEventListener("dragstart", end, options);
    event.target.addEventListener("dragend", end, options);
    const destination = (target: EventTarget | null) =>
      target instanceof Element &&
      !tree.contains(target) &&
      target.closest('[data-workbench-panel="main"], [data-workbench-panel-header], [data-workbench-tab-tray]');
    doc.addEventListener(
      "dragover",
      (drag) => {
        if (destination(drag.target)) drag.preventDefault();
      },
      options,
    );
    doc.addEventListener(
      "drop",
      (drop) => {
        controller.abort();
        if (!destination(drop.target)) return;
        if (createTreeTabDropHandler(workbench)(node, { x: drop.clientX, y: drop.clientY })) {
          drop.preventDefault();
          drop.stopPropagation();
        }
      },
      options,
    );
  };
