import { defaultRangeExtractor } from "@tanstack/react-virtual";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { type DragEvent, type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { useVirtualizer } from "@/utils/use-virtualizer";
import { CollectionPageBoundary } from "../collection-view/collection-page-boundary";
import type { KanbanRendererBoardColumn } from "./kanban-renderer-board";
import { BoardEntry, type BoardEntryData } from "./kanban-renderer-board-entry";
import { KanbanCardSkeleton } from "./kanban-renderer-skeleton";
import { shouldVirtualizeKanban } from "./kanban-renderer-virtualization";

interface BoardColumnCardsProps {
  onLoadMore?: () => void;
  loadingMore?: boolean;
  loadedPage: string | number;
  column: KanbanRendererBoardColumn;
  selectedItemId: string | null;
  draggedKey: string | null;
  revealedItemId: string | null;
  onDragStart: (itemId: string) => (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  onDragTarget: () => void;
  onDrop: (event: DragEvent<HTMLElement>, beforeItemId?: string, groupKey?: string) => void;
}

export const BoardColumnCards = (props: BoardColumnCardsProps) => {
  const { column, selectedItemId, draggedKey, revealedItemId, onDragStart, onDragEnd, onDragTarget, onDrop } = props;
  // With no aggregate count, populated columns can still request the next page.
  const hasMoreCards = column.count ? column.count > column.items.length : column.items.length > 0;
  const viewport = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const entries: BoardEntryData[] = column.groups?.length
    ? column.groups.flatMap((group) => [
        { key: JSON.stringify(["group", column.id, group.key]), group },
        ...(collapsed[group.key]
          ? []
          : group.items.map((item) => ({
              key: JSON.stringify(["row", column.id, group.key, item.id]),
              item,
              groupKey: group.key,
            }))),
      ])
    : column.items.map((item) => ({ key: JSON.stringify(["row", column.id, item.id]), item }));
  // A paged column can start short. Choose its rendering mode from the full count so appending
  // a page does not replace the focused card or reset the viewport when crossing the threshold.
  const virtualize = shouldVirtualizeKanban(Math.max(entries.length, column.count ?? 0));
  const { virtualizer, virtualItems, totalSize } = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: entries.length,
    enabled: virtualize,
    getScrollElement: () => viewport.current,
    getItemKey: (index) => entries[index].key,
    estimateSize: (index) => (entries[index].group ? 32 : 100),
    overscan: 5,
    rangeExtractor: (range) => {
      const indexes = new Set(defaultRangeExtractor(range));
      for (const key of [focusedKey, focusTarget, draggedKey]) {
        const index = entries.findIndex((entry) => entry.key === key);
        if (index >= 0) indexes.add(index);
      }
      for (const id of [revealedItemId]) {
        const index = entries.findIndex((entry) => entry.item?.id === id);
        if (index >= 0) indexes.add(index);
      }
      return [...indexes].sort((a, b) => a - b);
    },
  });
  const revealIndex = entries.findIndex((entry) => entry.item?.id === revealedItemId);
  const revealKey = revealIndex >= 0 ? entries[revealIndex]?.key : undefined;
  useLayoutEffect(() => {
    if (!revealKey) return;
    if (virtualize) {
      virtualizer.scrollToIndex(revealIndex, { align: "auto" });
      return;
    }
    const target = [...(viewport.current?.querySelectorAll<HTMLElement>("[data-board-key]") ?? [])].find(
      (element) => element.dataset.boardKey === revealKey,
    );
    target?.scrollIntoView({ block: "nearest" });
  }, [revealIndex, revealKey, virtualize, virtualizer]);
  useLayoutEffect(() => {
    if (!focusTarget) return;
    const target = [...(viewport.current?.querySelectorAll<HTMLElement>("[data-board-key]") ?? [])].find(
      (element) => element.dataset.boardKey === focusTarget,
    );
    target?.focus({ preventScroll: virtualize });
    if (target) setFocusTarget(null);
  }, [focusTarget, virtualize]);

  const handleKeyboard = (event: KeyboardEvent<HTMLElement>, index: number) => {
    if (event.target !== event.currentTarget) return;
    let target = index;
    if (event.key === "ArrowDown") target = Math.min(index + 1, entries.length - 1);
    else if (event.key === "ArrowUp") target = Math.max(index - 1, 0);
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") target = entries.length - 1;
    else return;
    event.preventDefault();
    if (virtualize) virtualizer.scrollToIndex(target, { align: "auto" });
    setFocusTarget(entries[target].key);
  };
  const dragOver = (event: DragEvent<HTMLElement>, key: string, card: boolean) => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    setDropKey(key);
    if (card) onDragTarget();
  };
  const renderedEntries = virtualize
    ? virtualItems.map((virtual) => ({ entry: entries[virtual.index], index: virtual.index, start: virtual.start }))
    : entries.map((entry, index) => ({ entry, index, start: undefined }));

  return (
    <ScrollArea className="pstdio-kanban-column-scroll">
      <ScrollAreaViewport ref={viewport} data-board-column-viewport={column.id} aria-label={column.label}>
        <ScrollAreaContent>
          {column.items.length === 0 && column.totalCount ? (
            <div className="pstdio-kanban-column-empty">
              <div>No matching cards</div>
              <div>
                {column.totalCount} {column.totalCount === 1 ? "card" : "cards"} hidden by search
              </div>
            </div>
          ) : null}
          <div style={virtualize ? { position: "relative", height: totalSize } : undefined}>
            {renderedEntries.map(({ entry, index, start }) => {
              const { item, group } = entry;
              const groupKey = group?.key ?? entry.groupKey;
              const drop = (event: DragEvent<HTMLElement>) => {
                setDropKey(null);
                onDrop(event, item?.id, groupKey);
              };
              return (
                <div
                  key={entry.key}
                  data-index={index}
                  ref={start === undefined ? undefined : virtualizer.measureElement}
                  style={start === undefined ? undefined : { position: "absolute", top: start }}
                  className="pstdio-kanban-entry"
                  data-column-id={column.id}
                  data-group-key={groupKey}
                >
                  <BoardEntry
                    entry={entry}
                    index={index}
                    selectedItemId={selectedItemId}
                    collapsed={Boolean(group && collapsed[group.key])}
                    dropTarget={dropKey === entry.key}
                    onFocus={() => setFocusedKey(entry.key)}
                    onKeyboard={handleKeyboard}
                    onToggle={() => {
                      if (group) setCollapsed((current) => ({ ...current, [group.key]: !current[group.key] }));
                    }}
                    onDragOver={(event) => dragOver(event, entry.key, Boolean(item))}
                    onDrop={drop}
                    onDragStart={onDragStart}
                    onDragEnd={onDragEnd}
                  />
                </div>
              );
            })}
          </div>
          {props.onLoadMore && !draggedKey && hasMoreCards ? (
            <CollectionPageBoundary
              key={props.loadedPage}
              loading={props.loadingMore}
              onLoadMore={props.onLoadMore}
              placeholder={
                <div className="pstdio-kanban-entry">
                  <KanbanCardSkeleton />
                </div>
              }
            />
          ) : null}
        </ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar orientation="vertical">
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  );
};
