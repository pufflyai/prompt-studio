import type { WorkbenchCore } from "../../model";
import type { WorkbenchColumn, WorkbenchPositionedRegion } from "../../model/registries/layout/panel-positions";

type LaneItem = WorkbenchPositionedRegion | "content";
/** The panels a dragged panel can pass, in the order they are drawn. */
export interface PanelLane {
  axis: "x" | "y";
  items: LaneItem[];
  find(item: LaneItem): HTMLElement | null | undefined;
  /** Makes the move real: the dragged panel now sits beyond `past`. */
  commit(past: LaneItem): void;
}

// Desktop keeps other projects mounted in inert scopes before the current one.
export const activePanelElement = (selector: string) =>
  document.querySelector<HTMLElement>(`${selector}:not([inert] *)`);

const splitPane = (content: Element | null) => content?.closest("[data-split-panel-content]")?.parentElement;

export const findPanel = (region: WorkbenchPositionedRegion): HTMLElement | null | undefined => {
  if (region === "activity") return activePanelElement('[data-workbench-panel-drag="activity"]');
  if (region === "secondary") return splitPane(activePanelElement('[data-workbench-panel="secondary"]'));
  const slot = activePanelElement(`[data-workbench-column="${region}"]`);
  return region === "main" ? slot?.parentElement : splitPane(slot);
};

const columnLane = (workbench: WorkbenchCore, region: WorkbenchPositionedRegion): PanelLane | undefined => {
  const { left, right } = workbench.shell.getColumnReach(region);
  if (!left.length && !right.length) return undefined;
  return {
    axis: "x",
    items: [...[...left].reverse(), region, ...right],
    find: (column) => findPanel(column as WorkbenchColumn),
    commit: (past) => workbench.shell.movePanelPast(region as WorkbenchColumn, past as WorkbenchColumn),
  };
};

/** Main and Bottom trade places inside their column. */
const stackLane = (workbench: WorkbenchCore, region: WorkbenchPositionedRegion): PanelLane | undefined => {
  if (region !== "main" && region !== "secondary") return undefined;
  if (!workbench.shell.getPanelPolicy("secondary").open) return undefined;
  if (!workbench.shell.getPanelPositions(region).includes("top")) return undefined;
  const top = workbench.shell.getArrangement().secondary === "top";
  return {
    axis: "y",
    items: top ? ["secondary", "main"] : ["main", "secondary"],
    find: (item) =>
      item === "main" ? activePanelElement('[data-workbench-panel="main"]')?.parentElement : findPanel("secondary"),
    commit: () => workbench.shell.repositionPanel("secondary", top ? "bottom" : "top"),
  };
};

const activityLane = (workbench: WorkbenchCore): PanelLane => {
  const edge = workbench.shell.getArrangement().activity;
  const opposite = { left: "right", right: "left", top: "bottom", bottom: "top" } as const;
  return {
    axis: edge === "left" || edge === "right" ? "x" : "y",
    items: edge === "left" || edge === "top" ? ["activity", "content"] : ["content", "activity"],
    find: (item) => {
      const activity = findPanel("activity");
      return item === "activity" ? activity : (activity?.nextElementSibling as HTMLElement | null | undefined);
    },
    commit: () => workbench.shell.repositionPanel("activity", opposite[edge]),
  };
};

/** Main can move among the columns or above Bottom. The first movement picks which. */
export const panelLane = (
  workbench: WorkbenchCore,
  region: WorkbenchPositionedRegion,
  delta: { x: number; y: number },
) => {
  if (region === "activity") return activityLane(workbench);
  const lanes = [columnLane(workbench, region), stackLane(workbench, region)].filter((lane) => lane !== undefined);
  const axis = Math.abs(delta.y) > Math.abs(delta.x) ? "y" : "x";
  return lanes.find((lane) => lane.axis === axis) ?? lanes[0];
};
