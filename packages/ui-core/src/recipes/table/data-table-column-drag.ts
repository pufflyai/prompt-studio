import type { Column, RowData, Table } from "@tanstack/react-table";
import { type DragEvent, type KeyboardEvent, useRef, useState } from "react";
import { type ColumnEdge, moveColumn } from "../../components/column-order";

const isRtl = (element: HTMLElement) => getComputedStyle(element).direction === "rtl";

const dropEdge = (event: DragEvent<HTMLTableCellElement>): ColumnEdge => {
  const { left, width } = event.currentTarget.getBoundingClientRect();
  const leftHalf = event.clientX < left + width / 2;
  return leftHalf !== isRtl(event.currentTarget) ? "before" : "after";
};

const sameGroup = <T extends RowData>(source: Column<T, unknown>, target: Column<T, unknown>) =>
  source.parent?.id === target.parent?.id && source.getIsPinned() === target.getIsPinned();

export const useColumnDrag = <T extends RowData>(table: Table<T>) => {
  const source = useRef<Column<T, unknown> | null>(null);
  const [draggedId, setDraggedId] = useState<string>();
  const [target, setTarget] = useState<{ id: string; edge: ColumnEdge }>();

  const end = () => {
    source.current = null;
    setDraggedId(undefined);
    setTarget(undefined);
  };

  const move = (from: string, to: string, edge: ColumnEdge) => {
    const columnIds = table.getAllLeafColumns().map(({ id }) => id);
    table.setColumnOrder((current) =>
      moveColumn([...current, ...columnIds.filter((id) => !current.includes(id))], from, to, edge),
    );
  };

  return (column: Column<T, unknown>) => {
    if (column.columns.length || column.getIsPinned()) return;
    const canDrop = () => {
      const current = source.current;
      return current && current.id !== column.id && sameGroup(current, column) ? current : undefined;
    };

    return {
      cell: {
        "data-column-dragged": draggedId === column.id || undefined,
        "data-column-drop-edge": target?.id === column.id ? target.edge : undefined,
        onDragOver: (event: DragEvent<HTMLTableCellElement>) => {
          if (!canDrop()) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          const edge = dropEdge(event);
          setTarget((previous) =>
            previous?.id === column.id && previous.edge === edge ? previous : { id: column.id, edge },
          );
        },
        onDragLeave: (event: DragEvent<HTMLTableCellElement>) => {
          if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
          setTarget((previous) => (previous?.id === column.id ? undefined : previous));
        },
        onDrop: (event: DragEvent<HTMLTableCellElement>) => {
          const current = canDrop();
          if (!current) return;
          event.preventDefault();
          move(current.id, column.id, dropEdge(event));
          end();
        },
      },
      handle: {
        draggable: true,
        onDragStart: (event: DragEvent<HTMLElement>) => {
          source.current = column;
          setDraggedId(column.id);
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", column.id);
        },
        onDragEnd: end,
      },
      keyboard: {
        "aria-keyshortcuts": "Alt+ArrowLeft Alt+ArrowRight",
        onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
          if (!event.altKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
          event.preventDefault();
          const backwards = (event.key === "ArrowLeft") !== isRtl(event.currentTarget);
          const siblings = table.getVisibleLeafColumns().filter((entry) => sameGroup(column, entry));
          const index = siblings.findIndex(({ id }) => id === column.id);
          const destination = siblings[index + (backwards ? -1 : 1)];
          if (!destination) return;
          const focus = event.currentTarget;
          move(column.id, destination.id, backwards ? "before" : "after");
          requestAnimationFrame(() => focus.focus({ preventScroll: true }));
        },
      },
    };
  };
};
