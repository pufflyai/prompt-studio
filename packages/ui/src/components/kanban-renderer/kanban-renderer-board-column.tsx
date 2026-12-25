import { Box, Stack, Text, useLocaleContext, useSlotRecipe } from "@chakra-ui/react";
import { defaultRangeExtractor } from "@tanstack/react-virtual";
import { type DragEvent, type FocusEvent, type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { findRecoveryTarget, getRovingTarget, ROVING_PAGE_SIZE } from "@/utils/roving-focus";
import { useVirtualizer } from "@/utils/use-virtualizer";
import { CollectionPageBoundary } from "../collection-view/collection-page-boundary";
import { nativeReorderMotion, reorderShift } from "../primitives/reorder-motion";
import { type BoardDropTarget, groupDropFeedback } from "./board-drop";
import type { KanbanRendererBoardColumn } from "./kanban-renderer-board";
import { BoardEntry, type BoardEntryData } from "./kanban-renderer-board-entry";
import { KanbanCardSkeleton } from "./kanban-renderer-skeleton";
import { shouldVirtualizeKanban } from "./kanban-renderer-virtualization";

interface BoardColumnCardsProps {
  swimlane?: boolean;
  onLoadMore?: () => void;
  loadingMore?: boolean;
  loadedPage: string | number;
  column: KanbanRendererBoardColumn;
  selectedItemId: string | null;
  /** Without manual order, cards still move between columns but do not offer reordering. */
  manualOrder?: boolean;
  draggedKey: string | null;
  draggedHeight?: number;
  revealedItemId: string | null;
  onDragStart: (itemId: string) => (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  target?: BoardDropTarget;
  /** Moves focus to the neighbouring column with Left and Right. */
  onLeaveColumn?: (direction: "previous" | "next") => void;
}

export const BoardColumnCards = (props: BoardColumnCardsProps) => {
  const { column, selectedItemId, draggedKey, revealedItemId, onDragStart, onDragEnd, target } = props;
  const { onLeaveColumn } = props;
  const { dir } = useLocaleContext();
  // With no aggregate count, populated columns can still request the next page.
  const hasMoreCards = column.count ? column.count > column.items.length : column.items.length > 0;
  const recipe = useSlotRecipe({ key: "kanbanBoardColumn" });
  const styles = recipe();
  const viewport = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  const activeGroup =
    target?.targetGroupKey === undefined
      ? undefined
      : column.groups?.find((group) => group.key === target.targetGroupKey);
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
  // One Tab stop per column: the focused card while focus is in the column, else the selected card, else the first.
  const entryKeys = entries.map((entry) => entry.key);
  const tabStopKey =
    [focusedKey, entries.find((entry) => entry.item && entry.item.id === selectedItemId)?.key].find(
      (key) => key && entryKeys.includes(key),
    ) ?? entryKeys[0];
  const previousKeys = useRef(entryKeys);
  useLayoutEffect(() => {
    const previous = previousKeys.current;
    previousKeys.current = entryKeys;
    if (!focusedKey || entryKeys.includes(focusedKey)) return;
    const document = viewport.current?.ownerDocument;
    // A card that moved away took focus with it. Keep the keyboard in this column.
    if (!document?.hasFocus() || document.activeElement !== document.body) return;
    const neighbour = findRecoveryTarget(previous, entryKeys, focusedKey);
    if (neighbour) setFocusTarget(neighbour);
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

  const handleKeyboard = (event: KeyboardEvent<HTMLDivElement>, index: number) => {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const forward = (event.key === "ArrowRight") !== (dir === "rtl");
      onLeaveColumn?.(forward ? "next" : "previous");
      return;
    }
    const target = getRovingTarget({
      key: event.key,
      index,
      count: entries.length,
      orientation: "vertical",
      pageSize: ROVING_PAGE_SIZE,
    });
    if (target === undefined) return;
    event.preventDefault();
    if (virtualize) virtualizer.scrollToIndex(target, { align: "auto" });
    setFocusTarget(entries[target].key);
  };
  const motion = boardEntryMotion(entries, draggedKey, target, activeGroup, props.draggedHeight);
  const renderedEntries = virtualize
    ? virtualItems.map((virtual) => ({ entry: entries[virtual.index], index: virtual.index, start: virtual.start }))
    : entries.map((entry, index) => ({ entry, index, start: undefined }));

  return (
    <ScrollArea
      flex={props.swimlane ? "1 1 auto" : "1"}
      maxH={props.swimlane ? "22rem" : undefined}
      minH="0"
      size="xs"
      viewportRef={viewport}
      viewportProps={{
        maxH: props.swimlane ? "22rem" : undefined,
        ...{ "data-board-column-viewport": column.id },
        "aria-label": column.label,
        // Focus left the column: its Tab stop goes back to the selected card. A card that moved away leaves no
        // related target, so focus recovery below still knows which card had focus.
        onBlur: (event: FocusEvent<HTMLDivElement>) => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setFocusedKey(null);
        },
      }}
      verticalScrollbarProps={{ css: styles.scrollbar }}
    >
      {column.items.length === 0 && column.totalCount ? (
        <Stack css={styles.empty} alignItems="center" gap="2xs" paddingY="xl" textAlign="center">
          <Text textStyle="label/S/regular" color="fg.muted">
            No matching cards
          </Text>
          <Text textStyle="label/XS" color="fg.subtle">
            {column.totalCount} {column.totalCount === 1 ? "card" : "cards"} hidden by search
          </Text>
        </Stack>
      ) : null}
      <Box position={virtualize ? "relative" : undefined} height={virtualize ? `${totalSize}px` : undefined}>
        {renderedEntries.map(({ entry, index, start }) => {
          const { item, group } = entry;
          const groupKey = group?.key ?? entry.groupKey;
          const feedback = groupDropFeedback(activeGroup, entry, entries[index + 1]);
          return (
            <Box
              key={entry.key}
              data-index={index}
              ref={start === undefined ? undefined : virtualizer.measureElement}
              position={start === undefined ? "relative" : "absolute"}
              top={start === undefined ? undefined : `${start}px`}
              left={start === undefined ? undefined : "0"}
              width="full"
              css={styles.entry}
              data-column-id={column.id}
              data-board-entry=""
              data-item-id={item?.id}
              data-group-key={groupKey}
              {...feedback}
            >
              <Box data-reorder-item={item?.id ?? entry.key} {...motion(index)}>
                <BoardEntry
                  entry={entry}
                  index={index}
                  selectedItemId={selectedItemId}
                  reorderable={props.manualOrder !== false}
                  collapsed={Boolean(group && collapsed[group.key])}
                  dropTarget={Boolean(feedback)}
                  tabIndex={entry.key === tabStopKey ? 0 : -1}
                  onFocus={() => setFocusedKey(entry.key)}
                  onKeyboard={handleKeyboard}
                  onToggle={() => {
                    if (group) setCollapsed((current) => ({ ...current, [group.key]: !current[group.key] }));
                  }}
                  onDragStart={onDragStart}
                  onDragEnd={onDragEnd}
                />
              </Box>
            </Box>
          );
        })}
      </Box>
      {props.onLoadMore && !draggedKey && hasMoreCards ? (
        <CollectionPageBoundary
          key={props.loadedPage}
          loading={props.loadingMore}
          onLoadMore={props.onLoadMore}
          placeholder={
            <Box css={styles.entry}>
              <KanbanCardSkeleton />
            </Box>
          }
        />
      ) : null}
    </ScrollArea>
  );
};

const boardEntryMotion = (
  entries: BoardEntryData[],
  draggedKey: string | null,
  target?: BoardDropTarget,
  activeGroup?: { key: string },
  height = 0,
) => {
  const source = draggedKey ? entries.findIndex((entry) => entry.key === draggedKey) : -1;
  let slot = target?.beforeItemId ? entries.findIndex((entry) => entry.item?.id === target.beforeItemId) : -1;
  if (slot < 0 && activeGroup) {
    slot = entries.findLastIndex((entry) => (entry.groupKey ?? entry.group?.key) === activeGroup.key) + 1;
  }
  return (index: number) => {
    const shift = reorderShift(index, source < 0 ? Infinity : source, slot < 0 ? Infinity : slot);
    return nativeReorderMotion(shift * height, Boolean(height && source === index), Boolean(height));
  };
};
