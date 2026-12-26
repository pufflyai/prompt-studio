import type { LayoutModel } from "../../registries/layout/layout-model";
import type { WorkbenchLayout, WorkbenchPanelRegion } from "../../registries/layout/layout-types";
import {
  arrangeColumns,
  panelPositions,
  resolveArrangement,
  resolveColumns,
  resolvePanelPosition,
  type WorkbenchColumn,
  type WorkbenchPanelPosition,
  type WorkbenchPositionedRegion,
} from "../../registries/layout/panel-positions";
import type { WorkbenchPanelPolicy } from "./panel-policy";

const swapSecondaryIntoSide = (layout: WorkbenchLayout, position: "left" | "right") => {
  const { side, secondary } = layout.regions;
  return {
    ...layout,
    arrangement: { ...layout.arrangement, side: position },
    locationSubPanelSelections:
      layout.locationSubPanelSelections &&
      Object.fromEntries(
        Object.entries(layout.locationSubPanelSelections).map(([key, selection]) => [
          key,
          { ...selection, side: selection.secondary, secondary: selection.side },
        ]),
      ),
    regions: {
      ...layout.regions,
      side: {
        ...side,
        widgets: secondary.widgets,
        activeWidgetId: secondary.activeWidgetId,
        savedWidgetOrder: secondary.savedWidgetOrder,
        visible: true,
        presentation: "attached" as const,
      },
      secondary: {
        ...secondary,
        widgets: side.widgets,
        activeWidgetId: side.activeWidgetId,
        savedWidgetOrder: side.savedWidgetOrder,
        visible: false,
      },
    },
  };
};

export const createPanelPositionController = (input: {
  layout: LayoutModel;
  getPolicy(region: WorkbenchPositionedRegion): WorkbenchPanelPolicy;
  getPanelDestinations(instanceId: string): WorkbenchPanelRegion[];
  onMoveSecondaryToSide(): void;
}) => {
  const canMoveSecondaryToSide = () => {
    const side = input.getPolicy("side");
    const secondary = input.getPolicy("secondary");
    if (
      side.open ||
      !side.movable ||
      !side.canOpen ||
      !side.acceptsTabs ||
      !secondary.open ||
      !secondary.movable ||
      !secondary.canClose ||
      !secondary.acceptsTabs
    )
      return false;
    const { regions } = input.layout.getLayout();
    return (
      regions.secondary.widgets.every((tab) => input.getPanelDestinations(tab.widgetId).includes("side")) &&
      regions.side.widgets.every((tab) => input.getPanelDestinations(tab.widgetId).includes("secondary"))
    );
  };
  const getPanelPositions = (region: WorkbenchPositionedRegion) => {
    if (!Object.hasOwn(panelPositions, region)) return [];
    if (!input.getPolicy(region).movable) return [];
    if (region === "main" && !input.getPolicy("secondary").open) return [];
    const verticalBlocked =
      (region === "main" || region === "secondary") &&
      (!input.getPolicy("main").movable || !input.getPolicy("secondary").movable);
    const positions: readonly WorkbenchPanelPosition[] = verticalBlocked ? [] : panelPositions[region];
    if (region === "secondary" && canMoveSecondaryToSide()) return [...positions, ...panelPositions.side];
    return positions;
  };
  const getArrangement = () => resolveArrangement(input.layout.getLayout().arrangement);
  /** The open columns from left to right. A closed or floating panel takes no place among them. */
  const getColumns = () => {
    const { regions } = input.layout.getLayout();
    const attached = regions.side.presentation !== "floating";
    return resolveColumns(getArrangement()).filter(
      (column) =>
        input.getPolicy(column).open &&
        (column !== "side" || attached) &&
        (column !== "sidenav" || regions.sidenav.widgets.length > 0),
    );
  };
  /** The open columns a panel can trade places with. A fixed panel stops it. */
  const getColumnReach = (region: WorkbenchPositionedRegion) => {
    const columns = getColumns();
    const index = columns.findIndex((column) => column === region);
    if (index < 0 || !input.getPolicy(region).movable) return { left: [], right: [] };
    const reach = (beyond: WorkbenchColumn[]) => {
      const fixed = beyond.findIndex((column) => column !== "main" && !input.getPolicy(column).movable);
      return fixed < 0 ? beyond : beyond.slice(0, fixed);
    };
    return { left: reach(columns.slice(0, index).reverse()), right: reach(columns.slice(index + 1)) };
  };
  /** Places a panel directly beyond an open column it can reach. */
  const movePanelPast = (region: WorkbenchColumn, past: WorkbenchColumn) => {
    const reach = getColumnReach(region);
    const leftward = reach.left.includes(past);
    if (!leftward && !reach.right.includes(past)) throw new Error(`Panel cannot move past ${past}: ${region}`);
    const layout = input.layout.getLayout();
    const visible = getColumns();
    const rest = resolveColumns(getArrangement()).filter((column) => column !== region);
    let index = rest.indexOf(past) + (leftward ? 0 : 1);
    // Moving past the last open panel reaches the edge, beyond any closed one.
    if (past === (leftward ? visible[0] : visible.at(-1))) index = leftward ? 0 : rest.length;
    rest.splice(index, 0, region);
    input.layout.restoreLayout({ ...layout, arrangement: { ...layout.arrangement, ...arrangeColumns(rest) } });
  };
  /** The moves on offer from where a panel is now. Columns move past one neighbor at a time. */
  const getPanelMoves = (region: WorkbenchPositionedRegion): WorkbenchPanelPosition[] => {
    const current = resolvePanelPosition(getArrangement(), region);
    const positions = getPanelPositions(region).filter((position) => position !== current);
    if (region !== "sidenav" && region !== "side" && region !== "main") return positions;
    const reach = getColumnReach(region);
    return [
      ...(["left", "right"] as const).filter((direction) => reach[direction].length),
      ...positions.filter((position) => position === "top" || position === "bottom"),
    ];
  };
  const repositionPanel = (region: WorkbenchPositionedRegion, position: WorkbenchPanelPosition) => {
    if (!getPanelPositions(region).includes(position)) throw new Error(`Panel cannot move to ${position}: ${region}`);
    const layout = input.layout.getLayout();
    if (region === "secondary" && (position === "left" || position === "right")) {
      input.layout.restoreLayout(swapSecondaryIntoSide(layout, position));
      input.onMoveSecondaryToSide();
      return;
    }
    const key = region === "main" ? "secondary" : region;
    let edge = position;
    if (region === "main") edge = position === "top" ? "bottom" : "top";
    input.layout.restoreLayout({ ...layout, arrangement: { ...layout.arrangement, [key]: edge } });
  };
  return {
    getArrangement,
    getPanelPositions,
    getPanelMoves,
    getColumnReach,
    movePanelPast,
    repositionPanel,
    movePanelToward(region: WorkbenchPositionedRegion, direction: WorkbenchPanelPosition) {
      const neighbor = direction === "left" || direction === "right" ? getColumnReach(region)[direction][0] : undefined;
      if (neighbor) movePanelPast(region as WorkbenchColumn, neighbor);
      else repositionPanel(region, direction);
    },
  };
};
