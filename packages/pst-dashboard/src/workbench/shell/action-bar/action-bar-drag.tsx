import { Box } from "@chakra-ui/react";
import {
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { nearestInLane, Portal, reorderMotion, slideWithin } from "@pstdio/ui";
import { type ReactNode, useRef, useState } from "react";
import type { ActionBarDropEdge } from "./action-bar-order";

interface ActionBarDrop {
  id: string;
  edge: ActionBarDropEdge;
}

export const useActionBarDrag = (
  horizontal: boolean,
  move: (id: string, targetId: string, edge: ActionBarDropEdge) => void,
) => {
  const viewport = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string>();
  const [drop, setDrop] = useState<ActionBarDrop>();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 5 } }),
  );
  const axis = horizontal ? "x" : "y";
  const collisionDetection: CollisionDetection = (args) => {
    const [nearest] = nearestInLane(axis, viewport)(args);
    const rect = nearest && args.droppableRects.get(nearest.id);
    if (!rect || nearest.id === args.active.id || !args.pointerCoordinates) return nearest ? [nearest] : [];
    const middle = horizontal ? rect.left + rect.width / 2 : rect.top + rect.height / 2;
    const drop: ActionBarDrop = {
      id: String(nearest.id),
      edge: args.pointerCoordinates[axis] < middle ? "before" : "after",
    };
    return [{ ...nearest, data: { drop } }];
  };
  const finish = () => {
    setActiveId(undefined);
    setDrop(undefined);
  };
  return {
    viewport,
    activeId,
    drop,
    setDrop,
    context: {
      sensors,
      collisionDetection,
      modifiers: [slideWithin(viewport, axis)],
      onDragStart: (event: DragStartEvent) => setActiveId(String(event.active.id)),
      onDragCancel: finish,
      onDragEnd: (event: DragEndEvent) => {
        const target = event.collisions?.[0]?.data?.drop as ActionBarDrop | undefined;
        finish();
        if (target) move(String(event.active.id), target.id, target.edge);
      },
    },
  };
};

interface SortableActionBarItemProps {
  id: string;
  reorderable: boolean;
  flexible?: boolean;
  horizontal: boolean;
  shift: number;
  gap: "xs" | "2xs";
  children: ReactNode;
}

export const SortableActionBarItem = (props: SortableActionBarItemProps) => {
  const { id, reorderable, horizontal, shift, gap, children, flexible } = props;
  const drag = useDraggable({ id, disabled: !reorderable });
  const target = useDroppable({ id, disabled: !reorderable });
  return (
    <Box
      ref={(node: HTMLDivElement | null) => {
        drag.setNodeRef(node);
        target.setNodeRef(node);
      }}
      flex={flexible ? "0 1 420px" : undefined}
      minW={flexible ? "0" : undefined}
      maxW={flexible ? "420px" : undefined}
      data-action-bar-item={id}
      data-dragging={drag.isDragging || undefined}
      {...reorderMotion(drag, shift, horizontal, gap)}
      position="relative"
      onPointerDownCapture={(event) => {
        // Menu triggers can prevent the mouse event that follows pointerdown.
        if (
          (event.target as Element).closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")
        )
          return;
        if (event.pointerType !== "touch" && event.currentTarget.contains(event.target as Node))
          drag.listeners?.onPointerDown?.(event);
      }}
      onTouchStartCapture={(event) => {
        if (
          (event.target as Element).closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")
        )
          return;
        if (event.currentTarget.contains(event.target as Node)) drag.listeners?.onTouchStart?.(event);
      }}
    >
      {children}
    </Box>
  );
};

export const ActionBarDragShield = () => (
  <Portal>
    <Box position="fixed" inset="0" zIndex="overlay" layerStyle="panelDragging" />
  </Portal>
);
