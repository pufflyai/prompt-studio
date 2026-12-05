import { type ReactNode, useState } from "react";
import type { DockPosition, WorkbenchRegionId } from "./docking";
import type { WorkbenchMode } from "./mode";
export type DockId = Exclude<WorkbenchRegionId, "main">;

export interface WorkbenchDock {
  label: string;
  content: ReactNode;
  /** Panel dimensions in CSS pixels. */
  size?: number;
  onSizeChange?: (pixels: number) => void;
  minSize?: number;
  maxSize?: number;
  visible?: boolean;
  /** Close a tabbed dock when its last tab is removed. Omit for fixed content. */
  tabCount?: number;
  onVisibleChange?: (visible: boolean) => void;
  collapsible?: boolean;
  resizable?: boolean;
  positions?: readonly DockPosition[];
  position?: DockPosition;
  floatingWidth?: number;
  /** Show the floating Side panel launcher when the dock is closed. */
  bubble?: boolean;
  onPositionChange?: (position: DockPosition) => void;
}

export const defaults = {
  navigation: { position: "left", size: 250, minSize: 200, positions: ["left", "right"] },
  side: { position: "right", size: 420, minSize: 320, positions: ["left", "right", "floating"] },
  bottom: { position: "bottom", size: 240, minSize: 128, positions: ["top", "bottom"] },
  activity: { position: "left", size: 48, minSize: 48, positions: ["left", "right", "top", "bottom"] },
} as const;
export const opposite = (edge: DockPosition) => (edge === "top" ? "bottom" : "top");

export const splitSize = (dock: WorkbenchDock, id: DockId, narrow: boolean) => {
  const size = dock.size ?? defaults[id].size;
  const min = dock.minSize ?? defaults[id].minSize;
  return {
    defaultSize: `${narrow ? Math.min(size, 240) : size}px`,
    minSize: `${narrow ? Math.min(min, 128) : min}px`,
    maxSize: dock.maxSize === undefined ? undefined : (`${dock.maxSize}px` as const),
  } as const;
};

// Stacked Side and Navigation use heights while the project keeps its desktop widths.
export const useDockSizes = () => {
  const [heights, setHeights] = useState<Partial<Record<DockId, number>>>({});
  return (dock: WorkbenchDock, id: DockId, stacked: boolean) => {
    const dimensions = splitSize(dock, id, stacked);
    if (!stacked || !dock.onSizeChange) return { ...dimensions, onSizeChange: dock.onSizeChange };
    const height = heights[id];
    return {
      ...dimensions,
      defaultSize: height === undefined ? dimensions.defaultSize : (`${height}px` as const),
      onSizeChange: (size: number) => setHeights((current) => ({ ...current, [id]: size })),
    };
  };
};

const tabEdges = (
  id: "bottom" | "side",
  edge: DockPosition,
  positions: readonly DockPosition[] | undefined,
  movable: boolean,
) => {
  const edges = id === "side" ? (["left", "right"] as const) : (["top", "bottom"] as const);
  return edges.filter((candidate) => (movable ? !positions || positions.includes(candidate) : candidate === edge));
};

export const visiblePosition = (edge: DockPosition, stacked: boolean) => {
  if (stacked && edge === "left") return "top";
  if (stacked && edge === "right") return "bottom";
  return edge;
};

export const useDockLayout = (
  docks: Record<DockId, WorkbenchDock | undefined>,
  mode: WorkbenchMode | undefined,
  fullscreen: boolean | undefined,
) => {
  const [positions, setPositions] = useState<Partial<Record<DockId, DockPosition>>>({});
  const [visibility, setVisibility] = useState<Partial<Record<DockId, boolean>>>({});
  const settings = (id: WorkbenchRegionId) => mode?.regionSettings?.[id] ?? {};
  const position = (id: DockId) => {
    const edge = docks[id]?.position ?? positions[id] ?? defaults[id].position;
    return edge === "floating" && settings(id).floatable === false ? defaults[id].position : edge;
  };
  const presented = fullscreen && mode?.canFullscreen !== false;
  const visible = (id: DockId) => Boolean(!presented && docks[id] && (docks[id]?.visible ?? visibility[id] ?? true));
  const destinations = (id: WorkbenchRegionId): readonly DockPosition[] => {
    if (settings(id).movable === false || presented) return [];
    if (id === "main") {
      if (settings("bottom").movable === false || !visible("bottom") || !["top", "bottom"].includes(position("bottom")))
        return [];
      return (docks.bottom?.positions ?? defaults.bottom.positions)
        .filter((edge) => (edge === "top" || edge === "bottom") && edge !== position("bottom"))
        .map(opposite);
    }
    const available = docks[id]?.positions ?? defaults[id].positions;
    return available.filter((edge) =>
      edge === "floating" ? id === "side" && settings(id).floatable !== false : edge !== position(id),
    );
  };
  const setPosition = (id: DockId, edge: DockPosition) => {
    if (!docks[id]?.position) setPositions((current) => ({ ...current, [id]: edge }));
    docks[id]?.onPositionChange?.(edge);
  };
  const setVisible = (id: DockId, open: boolean) => {
    if (open && settings(id).canOpen === false) return;
    if (docks[id]?.visible === undefined) setVisibility((current) => ({ ...current, [id]: open }));
    docks[id]?.onVisibleChange?.(open);
  };
  const onSplitVisibility = (id: DockId, next: boolean) => {
    if (!docks[id] || presented || position(id) === "floating" || (!next && settings(id).canClose === false)) return;
    setVisible(id, next);
  };
  const dropEdges = (id: DockId) => {
    const dock = docks[id];
    if (presented || visible(id) || dock?.tabCount === undefined || (id !== "side" && id !== "bottom")) return;
    if (settings(id).canOpen === false || settings(id).acceptsTabs === false) return;
    return tabEdges(id, position(id), dock.positions, settings(id).movable !== false);
  };
  const splitPolicy = (id: DockId) => {
    const dock = docks[id];
    const policy = settings(id);
    const floating = position(id) === "floating";
    return {
      resizable: policy.resizable !== false && dock?.resizable !== false && !floating,
      collapsible: policy.canClose !== false && policy.collapsible !== false && dock?.collapsible !== false,
      hideHandle: presented || !dock || floating || (!visible(id) && policy.canOpen === false),
      tabCount: policy.canClose === false ? undefined : dock?.tabCount,
      tabEdges: dropEdges(id),
    };
  };
  return {
    settings,
    position,
    presented,
    visible,
    destinations,
    setPosition,
    setVisible,
    onSplitVisibility,
    splitPolicy,
  };
};
