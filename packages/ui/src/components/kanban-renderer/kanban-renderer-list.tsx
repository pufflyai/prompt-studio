import { Box } from "@chakra-ui/react";
import { defaultRangeExtractor } from "@tanstack/react-virtual";
import { type ComponentType, type ReactNode, useRef, useState } from "react";
import type { ResourceContextAction } from "@/components/overlays/resource-context-menu";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { useVirtualizer } from "@/utils/use-virtualizer";
import { CollectionPageBoundary } from "../collection-view/collection-page-boundary";
import { reorderShift } from "../primitives/reorder-motion";
import type { AttributeBadge } from "./kanban-renderer-helpers";
import { KanbanRendererListRow } from "./kanban-renderer-list-row";
import { KanbanListSkeletonRows } from "./kanban-renderer-skeleton";
import { shouldVirtualizeKanban } from "./kanban-renderer-virtualization";

export interface KanbanRendererListItem {
  id: string;
  eyebrow?: string;
  title: string;
  /** A property in its own column before the title. It replaces the eyebrow. */
  lead?: { text: string; width?: number };
  /** A muted property after the title. */
  summary?: string;
  emphasized?: boolean;
  /** Search text to mark in the title and eyebrow. */
  highlight?: string;
  isGroup?: boolean;
  note?: string;
  onNoteClick?: () => void;
  onCreate?: () => void;
  expandOnClick?: boolean;
  countBadge?: number;
  /** Unloaded rows in this group, when the provider supplies a full count. */
  remainingRows?: number;
  countColorPalette?: string;
  statusIcon?: ComponentType<{ size?: number | string }>;
  statusColor?: string;
  statusLabel?: string;
  statusColorPalette?: string;
  badges?: AttributeBadge[];
  customSlots?: ReactNode[];
  children?: KanbanRendererListItem[];
  onClick?: () => void;
  onBadgeChange?: (attributeId: string, value: unknown) => void;
  contextMenuActions?: ResourceContextAction[];
  draggable?: boolean;
  onDropRow?: (rowId: string) => void;
}

export type KanbanRendererListExpandedState = Record<string, boolean>;

export interface KanbanRendererListProps {
  manualOrder?: boolean;
  onLoadMore?: () => void;
  loadingMore?: boolean;
  pageCursor?: string | null;
  items: KanbanRendererListItem[];
  selectedItemId?: string | null;
  expandedGroups?: KanbanRendererListExpandedState;
  onItemClick?: (item: KanbanRendererListItem) => void;
  onExpandedGroupChange?: (rowId: string, isExpanded: boolean) => void;
}

export interface FlattenedKanbanRendererListItem {
  id: string;
  item: KanbanRendererListItem;
  depth: number;
  isGroup: boolean;
  canExpand: boolean;
  pageBoundary?: true;
}

export const flattenKanbanRendererListItems = (
  items: KanbanRendererListItem[],
  expanded: KanbanRendererListExpandedState,
  depth = 0,
  includePageBoundaries = false,
) => {
  const rows: FlattenedKanbanRendererListItem[] = [];

  for (const item of items) {
    const hasMore = (item.remainingRows ?? 0) > 0;
    const canExpand = (item.children?.length ?? 0) > 0 || (includePageBoundaries && hasMore);
    rows.push({
      id: item.id,
      item,
      depth,
      isGroup: item.isGroup === true,
      canExpand,
    });

    if (canExpand && getRowIsExpanded(expanded, item.id)) {
      rows.push(...flattenKanbanRendererListItems(item.children ?? [], expanded, depth + 1, includePageBoundaries));
      if (includePageBoundaries && hasMore) {
        rows.push({
          id: JSON.stringify(["next-page", item.id]),
          item,
          depth: depth + 1,
          isGroup: false,
          canExpand: false,
          pageBoundary: true,
        });
      }
    }
  }

  return rows;
};

// Only the innermost destination group owns the highlight, including
// when the pointer is over one of its rows rather than its header.
export function listDropGroup(rows: FlattenedKanbanRendererListItem[], target: string | null) {
  if (!target) return;
  let start = rows.findIndex((row) => row.id === target);
  if (start < 0) return;
  let depth = rows[start].depth;
  if (!rows[start].isGroup) {
    while (--start >= 0) {
      const row = rows[start];
      if (row.depth >= depth) continue;
      if (row.isGroup) break;
      depth = row.depth;
    }
  }
  if (start < 0) return;
  let end = start;
  while (end + 1 < rows.length && rows[end + 1].depth > rows[start].depth) end++;
  return { start, end };
}

const getRowIsExpanded = (expandedState: KanbanRendererListExpandedState, rowId: string) => {
  return expandedState[rowId] !== false;
};

const updateExpandedState = (expandedState: KanbanRendererListExpandedState, rowId: string, isExpanded: boolean) => {
  return { ...expandedState, [rowId]: isExpanded };
};

const pageSkeletonCount = 3;
const listRowEstimate = 35;
const skeletonCount = (row?: FlattenedKanbanRendererListItem) =>
  Math.min(pageSkeletonCount, row?.item.remainingRows ?? pageSkeletonCount);

export const KanbanRendererList = (props: KanbanRendererListProps) => {
  const { items, selectedItemId = null, expandedGroups, onItemClick, onExpandedGroupChange } = props;
  const [localExpandedGroups, setLocalExpandedGroups] = useState<KanbanRendererListExpandedState>({});
  const [activeDropTargetId, setActiveDropTargetId] = useState<string | null>(null);
  const [dragged, setDragged] = useState<{ id: string; height: number } | null>(null);
  const draggedItemId = dragged?.id ?? null;
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);
  const expanded = expandedGroups ?? localExpandedGroups;
  const hasNextPage = Boolean(props.pageCursor || props.onLoadMore || props.loadingMore);
  const pagedGroups = items.some((item) => item.remainingRows !== undefined);
  const rows = flattenKanbanRendererListItems(items, expanded, 0, hasNextPage && pagedGroups);
  const source = dragged ? rows.findIndex((row) => row.id === dragged.id) : -1;
  // Group headers change attributes only. A sorted view owns its row order.
  const slot =
    activeDropTargetId && props.manualOrder !== false
      ? rows.findIndex((row) => row.id === activeDropTargetId && !row.isGroup)
      : -1;
  const group = listDropGroup(rows, activeDropTargetId);
  // A sorted list only moves rows between groups: the dragged row's own group headers would change nothing.
  const ownGroups = new Set<string>();
  if (props.manualOrder === false && source >= 0) {
    let depth = rows[source].depth;
    for (let index = source - 1; index >= 0 && depth > 0; index--) {
      if (rows[index].depth >= depth) continue;
      ownGroups.add(rows[index].id);
      depth = rows[index].depth;
    }
  }
  const virtualize = shouldVirtualizeKanban(rows.length);
  const pageBoundary = (row?: FlattenedKanbanRendererListItem) => (
    <CollectionPageBoundary
      key={props.pageCursor ?? rows.length}
      loading={props.loadingMore && !draggedItemId}
      onLoadMore={draggedItemId ? undefined : props.onLoadMore}
      loadingLabel={row ? `Loading more items in ${row.item.title}` : undefined}
      placeholder={<KanbanListSkeletonRows count={skeletonCount(row)} depth={row?.depth} />}
      reservePlaceholderSpace
    />
  );

  const handleExpandedChange = (rowId: string, isExpanded: boolean) => {
    onExpandedGroupChange?.(rowId, isExpanded);
    if (expandedGroups === undefined) {
      setLocalExpandedGroups((current) => updateExpandedState(current, rowId, isExpanded));
    }
  };

  const viewport = useRef<HTMLDivElement>(null);
  const { virtualizer, virtualItems, totalSize } = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: rows.length,
    enabled: virtualize,
    getScrollElement: () => viewport.current,
    getItemKey: (index) => rows[index].id,
    estimateSize: (index) => {
      const row = rows[index];
      if (row.pageBoundary) return skeletonCount(row) * listRowEstimate;
      return row.isGroup ? 29 : listRowEstimate;
    },
    overscan: 10,
    // Active rows keep their DOM node when scrolled beyond the visible range.
    rangeExtractor: (range) => {
      const indexes = new Set(defaultRangeExtractor(range));
      for (const id of [draggedItemId, focusedItemId]) {
        const index = rows.findIndex((row) => row.id === id);
        if (index >= 0) indexes.add(index);
      }
      return [...indexes].sort((a, b) => a - b);
    },
  });
  const renderedRows = virtualize
    ? virtualItems.map((virtual) => ({ row: rows[virtual.index], index: virtual.index, start: virtual.start }))
    : rows.map((row, index) => ({ row, index, start: undefined }));

  return (
    <ScrollArea flex="1" minH="0" viewportRef={viewport} viewportProps={{ "aria-label": "Collection list" }}>
      <Box
        data-kanban-list=""
        position={virtualize ? "relative" : undefined}
        height={virtualize ? `${totalSize}px` : undefined}
      >
        {renderedRows.map(({ row, index, start }) => {
          return (
            <Box
              key={row.id}
              data-index={index}
              ref={start === undefined ? undefined : virtualizer.measureElement}
              position={start === undefined ? undefined : "absolute"}
              top={start === undefined ? undefined : `${start}px`}
              left={start === undefined ? undefined : "0"}
              width="full"
              onFocusCapture={() => setFocusedItemId(row.id)}
              onBlurCapture={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setFocusedItemId(null);
              }}
            >
              {row.pageBoundary ? (
                pageBoundary(row)
              ) : (
                <KanbanRendererListRow
                  row={row}
                  isExpanded={getRowIsExpanded(expanded, row.id)}
                  selectedItemId={selectedItemId}
                  activeDropTargetId={activeDropTargetId}
                  groupDrop={
                    group && index >= group.start && index <= group.end
                      ? { first: index === group.start, last: index === group.end }
                      : undefined
                  }
                  draggedItemId={draggedItemId}
                  acceptsDrop={!ownGroups.has(row.id)}
                  offset={
                    source >= 0 && slot >= 0 && dragged ? reorderShift(index, source, slot) * dragged.height : undefined
                  }
                  onDraggedItemChange={setDragged}
                  onDropTargetChange={setActiveDropTargetId}
                  onItemClick={onItemClick}
                  onExpandedChange={handleExpandedChange}
                />
              )}
            </Box>
          );
        })}
      </Box>
      {hasNextPage && !pagedGroups ? pageBoundary() : null}
    </ScrollArea>
  );
};
