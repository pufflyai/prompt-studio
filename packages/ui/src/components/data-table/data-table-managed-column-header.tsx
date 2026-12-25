import { chakra, Table } from "@chakra-ui/react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { type ComponentProps, useRef } from "react";

interface ResizeHandleProps {
  label: string;
  width?: number;
  onResize: (width: number | undefined) => void;
}

interface ColumnResize {
  pointerId: number;
  startX: number;
  startWidth: number;
  scale: number;
  previousWidth?: number;
}

const clampWidth = (width: number) => Math.round(Math.max(56, width));

const DataTableResizeHandle = (props: ResizeHandleProps) => {
  const { label, width, onResize } = props;
  const resizeRef = useRef<ColumnResize | null>(null);

  return (
    <chakra.button
      type="button"
      aria-label={`Resize ${label} column`}
      aria-description="Use Left and Right Arrow to resize. Press Home to reset."
      data-column-resize=""
      onDoubleClick={() => onResize(undefined)}
      onKeyDown={(event) => {
        const header = event.currentTarget.closest("th");
        if (!header) return;
        if (event.key === "Home") {
          event.preventDefault();
          onResize(undefined);
        }
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          const currentWidth = header.offsetWidth;
          const delta = event.key === "ArrowLeft" ? -10 : 10;
          onResize(clampWidth(currentWidth + delta));
        }
      }}
      onPointerDown={(event) => {
        const header = event.currentTarget.closest("th");
        if (event.button !== 0 || !header || resizeRef.current) return;
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        resizeRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startWidth: header.offsetWidth,
          scale: header.getBoundingClientRect().width / header.offsetWidth,
          previousWidth: width,
        };
        event.currentTarget.dataset.resizing = "true";
      }}
      onPointerMove={(event) => {
        const resize = resizeRef.current;
        if (resize?.pointerId !== event.pointerId) return;
        const delta = (event.clientX - resize.startX) / resize.scale;
        if (delta !== 0 || resize.previousWidth !== undefined) onResize(clampWidth(resize.startWidth + delta));
        else onResize(undefined);
      }}
      onPointerUp={(event) => {
        if (resizeRef.current?.pointerId !== event.pointerId) return;
        resizeRef.current = null;
        delete event.currentTarget.dataset.resizing;
      }}
      onLostPointerCapture={(event) => {
        const resize = resizeRef.current;
        if (resize?.pointerId !== event.pointerId) return;
        resizeRef.current = null;
        delete event.currentTarget.dataset.resizing;
        onResize(resize.previousWidth);
      }}
    />
  );
};

interface DataTableManagedColumnHeaderProps extends ComponentProps<typeof Table.ColumnHeader> {
  columnId: string;
  label: string;
  canMove?: boolean;
  columnWidth?: number;
  onResize?: ResizeHandleProps["onResize"];
}

export const DataTableManagedColumnHeader = (props: DataTableManagedColumnHeaderProps) => {
  const { columnId, label, canMove, columnWidth, onResize, children, style, onPointerDown, onKeyDown, ...headerProps } =
    props;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } = useSortable({
    id: columnId,
    disabled: { draggable: !canMove, droppable: !canMove },
  });

  return (
    <Table.ColumnHeader
      {...headerProps}
      ref={setNodeRef}
      aria-label={onResize || canMove ? label : undefined}
      aria-describedby={canMove ? attributes["aria-describedby"] : headerProps["aria-describedby"]}
      tabIndex={canMove ? attributes.tabIndex : headerProps.tabIndex}
      data-column-id={columnId}
      data-column-reorderable={canMove || undefined}
      data-column-drop-target={isOver || undefined}
      data-column-moving={isDragging || undefined}
      paddingInlineEnd={onResize ? "lg" : headerProps.paddingInlineEnd}
      position="relative"
      style={{
        ...style,
        transform: transform ? CSS.Translate.toString({ ...transform, y: 0 }) : undefined,
        transition,
      }}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        if (event.defaultPrevented || !canMove) return;
        if (!(event.target instanceof Element)) return;
        // React delivers events from portaled menus here too; only presses inside the header start a drag.
        if (!event.currentTarget.contains(event.target)) return;
        const control = event.target.closest(
          "button, a, input, select, textarea, [role=button], [contenteditable=true]",
        );
        if (control && event.currentTarget.contains(control)) return;
        listeners?.onPointerDown?.(event);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (!event.defaultPrevented && canMove && event.target === event.currentTarget) listeners?.onKeyDown?.(event);
      }}
    >
      {children}
      {onResize ? <DataTableResizeHandle label={label} width={columnWidth} onResize={onResize} /> : null}
    </Table.ColumnHeader>
  );
};
