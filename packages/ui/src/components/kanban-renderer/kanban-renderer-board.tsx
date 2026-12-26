import { Badge, Box, Button, HStack, Icon, Stack, Text, useSlotRecipe } from "@chakra-ui/react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { type ComponentProps, type ComponentType, type DragEvent, type ReactNode, useState } from "react";
import type { ResourceContextAction } from "@/components/overlays/resource-context-menu";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { boardContentProps } from "./board-content-props";
import { acceptedDropTarget, type BoardDropTarget, boardDropTarget, columnDropFeedback } from "./board-drop";
import { BoardColumnCards } from "./kanban-renderer-board-column";
import { ColumnHeader } from "./kanban-renderer-board-column-header";
import { KanbanRendererCard } from "./kanban-renderer-card";
import { KanbanCardSkeleton } from "./kanban-renderer-skeleton";
import { useSwimlanePaging } from "./swimlane-paging";
import { canDropInLane, type Swimlane } from "./swimlanes";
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
  /** @deprecated Remove this option. Cards can always be dragged between columns. */
  canCreate: boolean;
  actions: KanbanRendererBoardColumnAction[];
}

export type RenderBoardLane = (columns: KanbanRendererBoardColumn[]) => ReactNode;

interface KanbanRendererBoardProps {
  manualOrder?: boolean;
  renderLane?: RenderBoardLane;
  swimlanes?: Swimlane[];
  onLoadMore?: () => void;
  loadingMore?: boolean;
  pageCursor?: string | null;
  columns: KanbanRendererBoardColumn[];
  pendingCreations?: readonly KanbanRendererPendingCreation[];
  selectedItemId?: string | null;
  onMoveItem?: (
    itemId: string,
    targetColumnId: string,
    context?: { targetLane?: string; beforeItemId?: string; targetGroupKey?: string },
  ) => Promise<void> | void;
  onMoveToGroup?: (itemId: string, targetGroupKey: string, context?: { beforeItemId?: string }) => Promise<void> | void;
  onCreateStart?: (columnId: string) => void;
  onColumnAction?: (columnId: string, actionId: string) => Promise<void> | void;
}

export const KanbanRendererBoard = (props: KanbanRendererBoardProps) => {
  const { columns, selectedItemId = null, onMoveItem, onMoveToGroup, onCreateStart, onColumnAction } = props;
  const manualOrder = props.manualOrder !== false;
  // A page can append cards to a different column while this column's boundary stays visible.
  const loadedPage = props.pageCursor ?? columns.reduce((count, column) => count + column.items.length, 0);
  const columnRecipe = useSlotRecipe({ key: "kanbanBoardColumn" });
  const columnStyles = columnRecipe();
  const laneStyles = useSlotRecipe({ key: "kanbanLaneRow" })();

  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [target, setTarget] = useState<BoardDropTarget>();
  const [dragged, setDragged] = useState<{
    id: string;
    key: string | null;
    height: number;
    cell: string;
    groupKey?: string;
  }>();
  const [revealedItemId, setRevealedItemId] = useState<string | null>(null);
  const panViewportProps = useBoardPan();
  const dragScroll = useBoardDragScroll();

  const handleDragStart = (cell: string) => (itemId: string) => (event: DragEvent<HTMLDivElement>) => {
    event.dataTransfer.setData("text/plain", itemId);
    event.dataTransfer.effectAllowed = "move";
    const entry = event.currentTarget.closest<HTMLElement>("[data-board-entry]");
    setDragged({
      id: itemId,
      height: entry?.offsetHeight ?? event.currentTarget.offsetHeight,
      key: event.currentTarget.closest<HTMLElement>("[data-board-key]")?.dataset.boardKey ?? null,
      cell,
      groupKey: entry?.dataset.groupKey,
    });
    dragScroll.startDrag(event, itemId);
  };

  const handleDragEnd = () => {
    setTarget(undefined);
    setDragged(undefined);
  };

  const handleDragOver = (cell: string) => (event: DragEvent<HTMLDivElement>) => {
    if (!dragged) return;
    event.preventDefault();
    const next = acceptedDropTarget({ cell, ...boardDropTarget(event) }, dragged, manualOrder);
    if (!next) {
      event.dataTransfer.dropEffect = "none";
      setTarget(undefined);
      return;
    }
    event.dataTransfer.dropEffect = "move";
    if (
      target?.cell !== cell ||
      target.targetGroupKey !== next.targetGroupKey ||
      target.beforeItemId !== next.beforeItemId
    )
      setTarget(next);
  };

  const handleDragLeave = (cell: string) => (event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node)) return;
    setTarget((current) => (current?.cell === cell ? undefined : current));
  };

  const lanes = props.swimlanes;
  const rows = lanes ?? [undefined];
  const paging = useSwimlanePaging(lanes && !dragged && !props.loadingMore ? props.onLoadMore : undefined);
  const drop = (event: DragEvent<HTMLDivElement>, cell: string, columnId: string, lane?: Swimlane) => {
    event.preventDefault();
    event.stopPropagation();
    handleDragEnd();
    const itemId = event.dataTransfer.getData("text/plain");
    if (!itemId || itemId !== dragged?.id || !canDropInLane(lane, itemId)) return;
    const accepted = acceptedDropTarget({ cell, ...boardDropTarget(event) }, dragged, manualOrder);
    if (!accepted) return;
    const { beforeItemId, targetGroupKey } = accepted;
    setRevealedItemId(itemId);
    if (onMoveItem) onMoveItem(itemId, columnId, { beforeItemId, targetGroupKey, targetLane: lane?.value });
    else if (targetGroupKey) onMoveToGroup?.(itemId, targetGroupKey, { beforeItemId });
  };
  return (
    <ScrollArea
      height="100%"
      size="xs"
      showHorizontalScrollbar
      showVerticalScrollbar={Boolean(lanes)}
      viewportRef={dragScroll.viewportRef}
      viewportProps={{
        ...panViewportProps,
        ...paging,
      }}
      contentProps={boardContentProps(lanes ? columns.length : 0, Boolean(props.renderLane))}
    >
      {props.renderLane?.(columns)}
      {lanes && (
        <HStack align="stretch" gap="xs" position="sticky" top="0" zIndex="sticky" bg="bg" py="xs">
          {columns.map((column) => (
            <Stack
              key={column.id}
              flex="1 0 260px"
              minW="260px"
              bg="bg.subtle"
              borderRadius="sm"
              css={columnStyles.root}
            >
              <ColumnHeader column={column} onCreateStart={onCreateStart} onColumnAction={onColumnAction} />
              <PendingCards pending={props.pendingCreations} columnId={column.id} />
            </Stack>
          ))}
        </HStack>
      )}
      {rows.map((lane) => {
        const laneKey = JSON.stringify([lane?.value]);
        const closed = collapsed.has(laneKey);
        const layout = lane || props.renderLane ? "flex" : "contents";
        const toggle = () =>
          setCollapsed((current) => {
            const next = new Set(current);
            if (closed) next.delete(laneKey);
            else next.add(laneKey);
            return next;
          });
        return (
          <Stack
            key={laneKey}
            display={lane ? "flex" : "contents"}
            gap="xs"
            role={lane ? "region" : undefined}
            aria-label={lane?.label}
            onDragOverCapture={
              canDropInLane(lane, dragged?.id)
                ? undefined
                : (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    event.dataTransfer.dropEffect = "none";
                    setTarget(undefined);
                  }
            }
          >
            {lane && (
              <Button variant="ghost" size="xs" css={laneStyles.header} aria-expanded={!closed} onClick={toggle}>
                <HStack gap="xs" position="sticky" insetInlineStart="xs" colorPalette={lane.color ?? "gray"}>
                  <Icon as={closed ? ChevronRight : ChevronDown} css={laneStyles.grip} />
                  <Box css={laneStyles.swatch} />
                  <Text css={laneStyles.title}>{lane.label}</Text>
                  <Badge variant="number" size="xs" colorPalette="gray">
                    {lane.count}
                    {props.pageCursor ? "+" : ""}
                  </Badge>
                </HStack>
              </Button>
            )}
            <Stack
              data-board-row={laneKey}
              display={closed ? "none" : layout}
              direction="row"
              gap="xs"
              flex={lane ? undefined : "1"}
              minH="0"
            >
              {(lane?.columns ?? columns).map((column) => {
                const cell = JSON.stringify([laneKey, column.id]);
                const feedback = columnDropFeedback(target, cell);
                return (
                  <Stack
                    key={column.id}
                    data-testid={`board-column-${column.id}`}
                    gap="xs"
                    css={columnStyles.root}
                    borderWidth="1px"
                    borderRadius="sm"
                    data-has-groups={Boolean(column.groups?.length)}
                    data-drop-target={feedback.kind}
                    height={lane ? undefined : "100%"}
                    minH={lane ? "4rem" : "240px"}
                    overflow="hidden"
                    minW="260px"
                    flex="1 0 260px"
                    onDragOver={handleDragOver(cell)}
                    onDragLeave={handleDragLeave(cell)}
                    onDrop={(event) => drop(event, cell, column.id, lane)}
                  >
                    {!lane && (
                      <>
                        <ColumnHeader column={column} onCreateStart={onCreateStart} onColumnAction={onColumnAction} />
                        <PendingCards pending={props.pendingCreations} columnId={column.id} />
                      </>
                    )}
                    <BoardColumnCards
                      swimlane={Boolean(lane)}
                      onLoadMore={lane ? undefined : props.onLoadMore}
                      loadingMore={props.loadingMore}
                      loadedPage={loadedPage}
                      column={column}
                      selectedItemId={selectedItemId}
                      draggedKey={dragged?.key ?? null}
                      manualOrder={manualOrder}
                      draggedHeight={target && manualOrder ? dragged?.height : undefined}
                      revealedItemId={revealedItemId}
                      onDragStart={handleDragStart(cell)}
                      onDragEnd={handleDragEnd}
                      target={feedback.active}
                      onLeaveColumn={(direction) =>
                        focusColumn(dragScroll.viewportRef.current, columns, laneKey, column.id, direction)
                      }
                    />
                  </Stack>
                );
              })}
            </Stack>
          </Stack>
        );
      })}
      {lanes && props.loadingMore && <KanbanCardSkeleton />}
    </ScrollArea>
  );
};
const PendingCards = ({
  pending,
  columnId,
}: {
  pending?: readonly KanbanRendererPendingCreation[];
  columnId: string;
}) =>
  pending
    ?.filter((creation) => creation.columnId === columnId)
    .map((creation) => (
      <Stack key={String(creation.key)} px="xs" role="status" data-testid="pending-board-creation">
        <KanbanRendererCard
          title={creation.title}
          eyebrow={creation.unconfirmed ? "Creation unconfirmed" : "Creating…"}
        />
      </Stack>
    ));

const focusColumn = (
  board: HTMLDivElement | null,
  columns: KanbanRendererBoardColumn[],
  laneKey: string,
  fromId: string,
  direction: "previous" | "next",
) => {
  if (!board) return;
  const step = direction === "next" ? 1 : -1;
  const viewports = [...board.querySelectorAll<HTMLElement>("[data-board-column-viewport]")];
  // Empty columns have nothing to focus; step over them to the next column that has a card.
  for (let index = columns.findIndex((column) => column.id === fromId) + step; columns[index]; index += step) {
    const id = columns[index]!.id;
    const entries = [
      ...(viewports
        .find(
          (element) =>
            element.dataset.boardColumnViewport === id &&
            element.closest<HTMLElement>("[data-board-row]")?.dataset.boardRow === laneKey,
        )
        ?.querySelectorAll<HTMLElement>("[data-board-key]") ?? []),
    ];
    // The column's Tab stop, or its first rendered entry when a virtual column scrolled it away.
    const entry = entries.find((candidate) => candidate.tabIndex === 0) ?? entries[0];
    if (entry) return entry.focus();
  }
};
