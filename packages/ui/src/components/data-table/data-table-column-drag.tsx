import { DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { horizontalListSortingStrategy, SortableContext, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { type ReactNode, useId } from "react";
import { lockToAxis, nearestInLane } from "@/components/primitives/drag-motion";

interface DataTableColumnDragProps {
  columnIds: string[];
  onMove: (active: string, over: string) => void;
  children: ReactNode;
}

const dragAxis = [lockToAxis("x")];
const nearestOnAxis = nearestInLane("x");

export const DataTableColumnDrag = (props: DataTableColumnDragProps) => {
  const { columnIds, onMove, children } = props;
  const id = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    if (columnIds.includes(activeId) && columnIds.includes(overId)) onMove(activeId, overId);
  };

  return (
    <DndContext
      id={id}
      sensors={sensors}
      modifiers={dragAxis}
      collisionDetection={nearestOnAxis}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={columnIds} strategy={horizontalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
};
