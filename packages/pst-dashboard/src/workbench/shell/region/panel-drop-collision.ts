import type { CollisionDetection, UniqueIdentifier } from "@dnd-kit/core";
import type { WorkbenchPanelPosition } from "../../model/registries/layout/panel-positions";

const PANEL_LIFT_DISTANCE = 16;
/** A panel can land in a new place after this much travel, however far away that place is. */
export const PANEL_DROP_DISTANCE = 80;
/** An edge this close takes the panel, whichever way it came. */
const EDGE_REACH = 48;

interface Point {
  x: number;
  y: number;
}
interface PanelDropTarget {
  id: UniqueIdentifier;
  rect: { left: number; right: number; top: number; bottom: number };
}

export const resolvePanelDropTarget = (pointer: Point, origin: Point, targets: PanelDropTarget[]) => {
  let closest: UniqueIdentifier | undefined;
  // Close to the grab point, only a nearer destination takes the panel. That leaves room to keep the current placement.
  const travel = Math.hypot(pointer.x - origin.x, pointer.y - origin.y);
  let distance = travel < PANEL_DROP_DISTANCE ? travel : Number.POSITIVE_INFINITY;
  for (const { id, rect } of targets) {
    const candidate = Math.hypot(
      Math.max(rect.left - pointer.x, 0, pointer.x - rect.right),
      Math.max(rect.top - pointer.y, 0, pointer.y - rect.bottom),
    );
    if (candidate < distance) {
      closest = id;
      distance = candidate;
    }
  }
  return closest;
};

/** Edges that would turn a panel the other way. The pointer can approach one from anywhere in the layout. */
export const panelDropCollision = (args: Parameters<CollisionDetection>[0], origin: Point | undefined) => {
  const pointer = args.pointerCoordinates;
  if (!pointer || !origin || Math.hypot(pointer.x - origin.x, pointer.y - origin.y) < PANEL_LIFT_DISTANCE) return [];
  const moved = { x: pointer.x - origin.x, y: pointer.y - origin.y };
  const targets = args.droppableContainers
    .filter(({ data }) => data.current?.panelRegion === args.active.data.current?.panelRegion)
    .flatMap((container) => {
      const frame = container.node.current
        ?.closest('[data-workbench-panel-drop-frame="activity"]')
        ?.getBoundingClientRect();
      const rect = args.droppableRects.get(container.id);
      if (
        !rect ||
        !frame ||
        pointer.x < frame.left ||
        pointer.x > frame.right ||
        pointer.y < frame.top ||
        pointer.y > frame.bottom
      )
        return [];
      const edge = container.data.current?.position as WorkbenchPanelPosition;
      const [axis, cross] = edge === "left" || edge === "right" ? (["x", "y"] as const) : (["y", "x"] as const);
      const approach = edge === "left" || edge === "top" ? -moved[axis] : moved[axis];
      const distance = {
        left: pointer.x - rect.left,
        right: rect.right - pointer.x,
        top: pointer.y - rect.top,
        bottom: rect.bottom - pointer.y,
      }[edge];
      // A panel moving along its own lane stays there until it turns toward this edge or reaches it.
      if (approach < PANEL_LIFT_DISTANCE || (approach < Math.abs(moved[cross]) && distance > EDGE_REACH)) return [];
      return [{ id: container.id, rect }];
    });
  const id = resolvePanelDropTarget(pointer, origin, targets);
  return id === undefined ? [] : [{ id }];
};
