import { createContext } from "react";

const TREE_NODE_DATA_TYPE = "application/x-pstdio-tree-node";

interface TreeNodeDataTransfer {
  getData(type: string): string;
  setData(type: string, value: string): void;
}

export const writeDraggedTreeNodeId = (dataTransfer: TreeNodeDataTransfer, nodeId: string) => {
  dataTransfer.setData(TREE_NODE_DATA_TYPE, nodeId);
};

export const readDraggedTreeNodeId = (dataTransfer: TreeNodeDataTransfer) =>
  dataTransfer.getData(TREE_NODE_DATA_TYPE) || undefined;

/**
 * Receives a native row drag that no tree accepted, such as a reorderable row dropped on a tab strip.
 * Returns whether the host handled the drop.
 */
export const TreeListDropOutsideContext = createContext<
  ((nodeId: string, point: { x: number; y: number }) => boolean) | undefined
>(undefined);

type DropOutside = (nodeId: string, point: { x: number; y: number }) => boolean;

/**
 * While a row is dragged, lets the page outside every tree accept the drop and hands it to the host. A drag cancelled
 * with Escape, or released where a tree row refuses it, produces no drop and so opens nothing. Returns the cleanup.
 */
export const acceptOutsideDrops = (target: EventTarget, nodeId: string, dropOutside: DropOutside) => {
  const over = (event: Event) => {
    // A tree row, a tree background or another drop zone that accepts the drag has already claimed it.
    if (event.defaultPrevented) return;
    event.preventDefault();
    const { dataTransfer } = event as DragEvent;
    if (dataTransfer) dataTransfer.dropEffect = "move";
  };
  const drop = (event: Event) => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    const { clientX: x, clientY: y } = event as DragEvent;
    dropOutside(nodeId, { x, y });
  };
  target.addEventListener("dragover", over);
  target.addEventListener("drop", drop);
  return () => {
    target.removeEventListener("dragover", over);
    target.removeEventListener("drop", drop);
  };
};
