import type { TabDropPoint } from "../tabs/use-tab-reorder";

export type WorkbenchTabRegion = "main" | "side" | "bottom";

export type TabDockEdge = "left" | "right" | "top" | "bottom";
export interface WorkbenchTabDestination {
  pane: WorkbenchTabRegion;
  edge?: TabDockEdge;
  insertionIndex?: number;
  before?: string;
}

const closedDockAt = (root: HTMLElement, point: TabDropPoint, source: WorkbenchTabRegion) => {
  let nearest: WorkbenchTabDestination | undefined;
  let distance = 13;
  for (const boundary of root.querySelectorAll<HTMLElement>("[data-tab-dock-edges]")) {
    if (boundary.closest("[data-core-workbench]") !== root) continue;
    const pane = boundary.dataset.dockBoundary;
    if ((pane !== "side" && pane !== "bottom") || pane === source) continue;
    const rect = boundary.getBoundingClientRect();
    if (point.x < rect.left || point.x > rect.right || point.y < rect.top || point.y > rect.bottom) continue;
    const distances = {
      left: point.x - rect.left,
      right: rect.right - point.x,
      top: point.y - rect.top,
      bottom: rect.bottom - point.y,
    };
    for (const edge of boundary.dataset.tabDockEdges!.split(" ") as TabDockEdge[]) {
      if (distances[edge] >= distance) continue;
      distance = distances[edge];
      nearest = { pane, edge };
    }
  }
  return nearest;
};

export const workbenchTabDestination = (
  root: HTMLElement | null,
  point: TabDropPoint | null,
  source: WorkbenchTabRegion,
): WorkbenchTabDestination | undefined => {
  if (!root || !point) return;
  const element = root.ownerDocument.elementFromPoint(point.x, point.y);
  if (!element || !root.contains(element)) return;
  const target = element.closest<HTMLElement>("[data-workbench-pane]");
  const pane = target?.dataset.workbenchPane;
  const host = element?.closest<HTMLElement>("[data-core-workbench]");
  if (root.matches("[data-core-workbench]") && host !== root) return;
  const list = element?.closest<HTMLElement>("[data-tab-tray] > [role=tablist]");
  // A tab strip owns insertion. The narrow edges of the remaining frame open closed docks.
  if (host && root.contains(host) && !list && !element.closest("[data-floating-panel]")) {
    const edge = closedDockAt(host, point, source);
    if (edge) return edge;
  }
  if (!target || (pane !== "main" && pane !== "side" && pane !== "bottom") || pane === source || !root.contains(target))
    return;
  if (target.closest("[data-dock-region]")?.getAttribute("data-accepts-tabs") === "false") return;
  if (!list) return { pane };
  const tabs = [...list.querySelectorAll<HTMLElement>("[data-tab-value]")];
  const rtl = getComputedStyle(list).direction === "rtl";
  const index = tabs.findIndex((tab) => {
    const bounds = (tab.closest("[data-closable-tab]") ?? tab).getBoundingClientRect();
    const midpoint = bounds.left + bounds.width / 2;
    return rtl ? point.x > midpoint : point.x < midpoint;
  });
  return { pane, insertionIndex: index < 0 ? tabs.length : index, before: tabs[index]?.dataset.tabValue };
};
