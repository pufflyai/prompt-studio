import { DndContext, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { createContext, type ReactNode, useRef } from "react";
import { ReorderOverlay } from "../primitives/drag-image";
import { lockToAxis } from "../primitives/drag-motion";
import type { TreeListNode, TreeListSection } from "./tree-list.types";
import { TreeListDropOutsideContext } from "./tree-list-drag";
import { createTreeListDropHandler, treeListCollisionDetection } from "./tree-list-drag-handling";
import { findNodeLocation, type TreeListMovePolicy, verticalTreeDrag } from "./tree-list-reorder";

// A new options object would refresh every drag handle via dnd-kit's activators.
const pointerOptions = { activationConstraint: { distance: 4 } };
export const useTreeListDragSensors = () => useSensors(useSensor(PointerSensor, pointerOptions));

// Rows stay in their column, and come along once dragged out toward a tab strip.
const leavableTreeDrag = [lockToAxis("y", true)];

/** Every section of the trees that share one drag, from top to bottom. */
export const SharedTreeListDragContext = createContext<TreeListSection[] | null>(null);

interface TreeListDragProviderProps {
  sections: TreeListSection[];
  canMove?: TreeListMovePolicy;
  onReorderSections?: (nextSectionIds: string[], sourceSectionId: string, destinationSectionId: string) => void;
  onReorderNodes?: (sectionId: string, nextNodeIds: string[]) => void;
  /** A host may accept navigation rows outside the tree, for example on a tab strip. */
  onDropOutside?: (node: TreeListNode, point: { x: number; y: number }) => boolean;
  children: ReactNode;
}

export const TreeListDragProvider = (props: TreeListDragProviderProps) => {
  const { sections, canMove, onReorderSections, onReorderNodes, children } = props;
  const sensors = useTreeListDragSensors();
  const collisionDetection = treeListCollisionDetection(sections, canMove);
  const point = useRef<{ x: number; y: number } | null>(null);
  const handleDragEnd = createTreeListDropHandler({ sections, canMove, onReorderSections, onReorderNodes });
  const { onDropOutside } = props;
  // Rows that save moves drag natively, so they report drops outside the tree on dragend.
  const dropOutside = onDropOutside
    ? (nodeId: string, at: { x: number; y: number }) => {
        const node = findNodeLocation(sections, nodeId)?.node;
        return Boolean(node && onDropOutside(node, at));
      }
    : undefined;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={(args) => {
        point.current = args.pointerCoordinates;
        return collisionDetection(args);
      }}
      onDragEnd={(event) => {
        const node = findNodeLocation(sections, String(event.active.id))?.node;
        if (node && point.current && props.onDropOutside?.(node, point.current)) return;
        handleDragEnd(event);
      }}
      {...(props.onDropOutside ? { modifiers: leavableTreeDrag } : verticalTreeDrag)}
    >
      <SharedTreeListDragContext.Provider value={sections}>
        <TreeListDropOutsideContext.Provider value={dropOutside}>{children}</TreeListDropOutsideContext.Provider>
      </SharedTreeListDragContext.Provider>
      <ReorderOverlay />
    </DndContext>
  );
};
