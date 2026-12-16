import { Stack, useSlotRecipe } from "@chakra-ui/react";
import { type ComponentProps, type ComponentType, type DragEvent, type ReactNode, useState } from "react";

import type { ResourceContextAction } from "@/components/overlays/resource-context-menu";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { BoardColumnCards } from "./kanban-renderer-board-column";
import { ColumnHeader } from "./kanban-renderer-board-column-header";
import { KanbanRendererCard } from "./kanban-renderer-card";
import type { KanbanRendererPendingCreation } from "./types";
import { useBoardDragScroll } from "./use-board-drag-scroll";
import { useBoardPan } from "./use-board-pan";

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

export type RenderBoardLane = (columns: KanbanRendererBoardColumn[]) => ReactNode;

interface KanbanRendererBoardProps {
  renderLane?: RenderBoardLane;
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
  const columnRecipe = useSlotRecipe({ key: "kanbanBoardColumn" });
  const columnStyles = columnRecipe();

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

  const focusColumn = (fromId: string, direction: "previous" | "next") => {
    const board = dragScroll.viewportRef.current;
    if (!board) return;
    const step = direction === "next" ? 1 : -1;
    const viewports = [...board.querySelectorAll<HTMLElement>("[data-board-column-viewport]")];
    // Empty columns have nothing to focus; step over them to the next column that has a card.
    for (let index = columns.findIndex((column) => column.id === fromId) + step; columns[index]; index += step) {
      const id = columns[index]!.id;
      const entries = [
        ...(viewports
          .find((element) => element.dataset.boardColumnViewport === id)
          ?.querySelectorAll<HTMLElement>("[data-board-key]") ?? []),
      ];
      // The column's Tab stop, or its first rendered entry when a virtual column scrolled it away.
      const entry = entries.find((candidate) => candidate.tabIndex === 0) ?? entries[0];
      if (entry) return entry.focus();
    }
  };

  const handleDragOver = (columnId: string) => (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setActiveColumn(columnId);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node)) return;
    setActiveColumn(null);
  };

  const handleDrop = (columnId: string) => (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setActiveColumn(null);
    setDraggedKey(null);

    const itemId = event.dataTransfer.getData("text/plain");
    if (!itemId) return;

    setRevealedItemId(itemId);
    onMoveItem?.(itemId, columnId);
  };

  return (
    <ScrollArea
      height="100%"
      size="xs"
      showHorizontalScrollbar
      showVerticalScrollbar={false}
      viewportRef={dragScroll.viewportRef}
      viewportProps={panViewportProps}
      contentProps={
        props.renderLane
          ? {
              display: "flex",
              flexDirection: "column",
              padding: "xs",
              minH: "100%",
              height: "100%",
              minW: "100%",
              width: "max-content",
            }
          : { display: "flex", alignItems: "stretch", gap: "xs", padding: "xs", minH: "100%" }
      }
    >
      {props.renderLane?.(columns)}
      <Stack display={props.renderLane ? "flex" : "contents"} direction="row" gap="xs" flex="1" minH="0">
        {columns.map((column) => (
          <Stack
            key={column.id}
            data-testid={`board-column-${column.id}`}
            gap="xs"
            css={columnStyles.root}
            borderWidth="1px"
            borderColor="border.subtle"
            borderRadius="sm"
            background={activeColumn === column.id ? "bg.active" : "bg.subtle"}
            transition="background 150ms ease"
            height="100%"
            minH="240px"
            overflow="hidden"
            minW="260px"
            flex="1 0 260px"
            onDragOver={handleDragOver(column.id)}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop(column.id)}
          >
            <ColumnHeader column={column} onCreateStart={onCreateStart} onColumnAction={onColumnAction} />
            {props.pendingCreations
              ?.filter((creation) => creation.columnId === column.id)
              .map((creation) => (
                <Stack key={String(creation.key)} px="xs" role="status" data-testid="pending-board-creation">
                  <KanbanRendererCard
                    title={creation.title}
                    eyebrow={creation.unconfirmed ? "Creation unconfirmed" : "Creating…"}
                  />
                </Stack>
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
              onLeaveColumn={(direction) => focusColumn(column.id, direction)}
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
          </Stack>
        ))}
      </Stack>
    </ScrollArea>
  );
};
