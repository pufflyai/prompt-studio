import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { type ComponentProps, type ComponentType, type DragEvent, useState } from "react";

import type { ResourceContextAction } from "@/components/overlays/resource-context-menu";
import { BoardColumnCards } from "./kanban-renderer-board-column";
import { ColumnHeader } from "./kanban-renderer-board-column-header";
import { KanbanRendererCard } from "./kanban-renderer-card";
import type { KanbanRendererPendingCreation } from "./types";
import { useBoardDragScroll } from "./use-board-drag-scroll";
import { useBoardPan } from "./use-board-pan";
import "./kanban-board.css";

type KanbanRendererCardProps = ComponentProps<typeof KanbanRendererCard>;

export interface KanbanRendererBoardItem {
  id: string;
  cardProps: Omit<KanbanRendererCardProps, "draggable" | "onDragStart" | "onDragEnd" | "isSelected">;
  contextMenuActions?: ResourceContextAction[];
}

export interface KanbanRendererBoardColumnAction {
  id: string;
  label: string;
  icon: ComponentType<{ size?: number | string }>;
}

export interface KanbanRendererBoardGroup {
  count?: number;
  key: string;
  label: string;
  items: KanbanRendererBoardItem[];
}

export interface KanbanRendererBoardColumn {
  count?: number;
  id: string;
  label: string;
  createLabel?: string;
  color?: string;
  icon?: string | null;
  items: KanbanRendererBoardItem[];
  groups?: KanbanRendererBoardGroup[];
  /** Cards in the column before search narrowed it. Set only while a search is active. */
  totalCount?: number;
  /** @deprecated Remove this option. Cards can always be dragged between columns. */
  canDragIn?: boolean;
  /** @deprecated Remove this option. Cards can always be dragged between columns. */
  canDragOut?: boolean;
  canCreate: boolean;
  actions: KanbanRendererBoardColumnAction[];
}

interface KanbanRendererBoardProps {
  onLoadMore?: () => void;
  loadingMore?: boolean;
  pageCursor?: string | null;
  columns: KanbanRendererBoardColumn[];
  pendingCreations?: readonly KanbanRendererPendingCreation[];
  selectedItemId?: string | null;
  onMoveItem?: (
    itemId: string,
    targetColumnId: string,
    context?: { beforeItemId?: string; targetGroupKey?: string },
  ) => Promise<void> | void;
  onMoveToGroup?: (itemId: string, targetGroupKey: string, context?: { beforeItemId?: string }) => Promise<void> | void;
  onCreateStart?: (columnId: string) => void;
  onColumnAction?: (columnId: string, actionId: string) => Promise<void> | void;
}

export const KanbanRendererBoard = (props: KanbanRendererBoardProps) => {
  const { columns, selectedItemId = null, onMoveItem, onMoveToGroup, onCreateStart, onColumnAction } = props;
  // A page can append cards to a different column while this column's boundary stays visible.
  const loadedPage = props.pageCursor ?? columns.reduce((count, column) => count + column.items.length, 0);

  const [activeColumn, setActiveColumn] = useState<string | null>(null);
  const [draggedKey, setDraggedKey] = useState<string | null>(null);
  const [revealedItemId, setRevealedItemId] = useState<string | null>(null);
  const panViewportProps = useBoardPan();
  const dragScroll = useBoardDragScroll();

  const handleDragStart = (itemId: string) => (event: DragEvent<HTMLDivElement>) => {
    event.dataTransfer.setData("text/plain", itemId);
    event.dataTransfer.effectAllowed = "move";
    setDraggedKey(event.currentTarget.closest<HTMLElement>("[data-board-key]")?.dataset.boardKey ?? null);
    dragScroll.startDrag(event);
  };

  const handleDragEnd = () => {
    setActiveColumn(null);
    setDraggedKey(null);
  };

  const handleDragOver = (columnId: string) => (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setActiveColumn(columnId);
  };

  const handleDragLeave = (event: DragEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node)) return;
    setActiveColumn(null);
  };

  const handleDrop = (columnId: string) => (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setActiveColumn(null);
    setDraggedKey(null);

    const itemId = event.dataTransfer.getData("text/plain");
    if (!itemId) return;

    setRevealedItemId(itemId);
    onMoveItem?.(itemId, columnId);
  };

  return (
    <ScrollArea className="pstdio-kanban-board">
      <ScrollAreaViewport className="pstdio-kanban-board-viewport" ref={dragScroll.viewportRef} {...panViewportProps}>
        <ScrollAreaContent className="pstdio-kanban-board-columns">
          {columns.map((column) => (
            <section
              key={column.id}
              data-testid={`board-column-${column.id}`}
              className="pstdio-kanban-column"
              aria-label={column.label}
              data-drop-target={activeColumn === column.id || undefined}
              onDragOver={handleDragOver(column.id)}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop(column.id)}
            >
              <ColumnHeader column={column} onCreateStart={onCreateStart} onColumnAction={onColumnAction} />
              {props.pendingCreations
                ?.filter((creation) => creation.columnId === column.id)
                .map((creation) => (
                  <div
                    key={String(creation.key)}
                    className="pstdio-kanban-pending-card"
                    role="status"
                    data-testid="pending-board-creation"
                  >
                    <KanbanRendererCard
                      title={creation.title}
                      eyebrow={creation.unconfirmed ? "Creation unconfirmed" : "Creating…"}
                    />
                  </div>
                ))}

              <BoardColumnCards
                onLoadMore={props.onLoadMore}
                loadingMore={props.loadingMore}
                loadedPage={loadedPage}
                column={column}
                selectedItemId={selectedItemId}
                draggedKey={draggedKey}
                revealedItemId={revealedItemId}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
                onDragTarget={() => setActiveColumn(column.id)}
                onDrop={(event, beforeItemId, targetGroupKey) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setActiveColumn(null);
                  setDraggedKey(null);
                  const itemId = event.dataTransfer.getData("text/plain");
                  if (!itemId || itemId === beforeItemId) return;
                  setRevealedItemId(itemId);
                  if (onMoveItem) onMoveItem(itemId, column.id, { beforeItemId, targetGroupKey });
                  else if (targetGroupKey) onMoveToGroup?.(itemId, targetGroupKey, { beforeItemId });
                }}
              />
            </section>
          ))}
        </ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar orientation="horizontal">
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  );
};
