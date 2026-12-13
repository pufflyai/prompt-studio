import { Box } from "@chakra-ui/react";
import { defaultRangeExtractor, measureElement } from "@tanstack/react-virtual";
import { useContext, useEffect, useLayoutEffect, useState } from "react";
import { useStickToBottomContext } from "use-stick-to-bottom";
import { useVirtualizer } from "@/utils/use-virtualizer";
import { shouldJumpToStart } from "./chat-home-key";
import { useMessageAnimationKeys } from "./chat-message-animation";
import { ChatMessageRowLayout } from "./chat-message-row-layout";
import {
  type ChatMessageRow,
  getChatStickyRowIndex,
  hasChatRowGap,
  isChatMessageContinuation,
} from "./chat-message-rows";
import { ChatOutline } from "./chat-outline";
import { ChatToolExpansionContext } from "./chat-tool-expansion";
import { useChatMessageVisibility } from "./use-chat-message-visibility";
import { useTailReady } from "./use-chat-tail-ready";
import { ToolActivityContext } from "./working-activity";

interface ChatMessageListProps {
  outlineHost?: HTMLElement | null;
  rows: ChatMessageRow[];
  hideActiveQuestionForms: boolean;
  expandedStickyMessageKeys: Set<string>;
  onToggleStickyMessage: (rowKey: string) => void;
  onReady?: () => void;
  onVisibleMessageIdsChange?: (ids: string[]) => void;
  onForkMessage?: (messageId: string) => void | Promise<void>;
  forkDisabledReason?: string;
}

const ESTIMATED_MESSAGE_HEIGHT = 360;
const VIRTUAL_LIST_OVERSCAN = 4;
const VIRTUAL_LIST_GAP = 8;
const retainTailOffset = () => false;

export const ChatMessageList = (props: ChatMessageListProps) => {
  const {
    rows,
    hideActiveQuestionForms,
    expandedStickyMessageKeys,
    onToggleStickyMessage,
    onReady,
    onForkMessage,
    forkDisabledReason,
  } = props;
  const { scrollRef, state, stopScroll, isAtBottom } = useStickToBottomContext();
  const rowKeys = rows.map((row) => row.key);
  const animatedKeys = useMessageAnimationKeys(rowKeys);
  const activity = useContext(ToolActivityContext);
  const [toolExpansion] = useState(() => new Map<string, Set<string>>());
  const initialHeight = scrollRef.current?.clientHeight || 1;
  const gapCount = rows.reduce((count, _row, index) => count + Number(hasChatRowGap(rows, index)), 0);
  const { virtualizer, virtualItems, totalSize, measurements } = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: rows.length,
    getScrollElement: () => scrollRef.current as HTMLDivElement | null,
    estimateSize: (index) => ESTIMATED_MESSAGE_HEIGHT + (hasChatRowGap(rows, index) ? VIRTUAL_LIST_GAP : 0),
    measureElement: (element, entry, instance) => {
      // Read the live follower at measurement time; lock changes need not render this component.
      // The virtualizer retains its normal reader anchoring when the conversation stops following.
      instance.shouldAdjustScrollPositionOnItemSizeChange = state.isAtBottom ? retainTailOffset : undefined;
      return measureElement(element, entry, instance);
    },
    getItemKey: (index) => rowKeys[index],
    overscan: VIRTUAL_LIST_OVERSCAN,
    initialRect: { width: 0, height: initialHeight },
    initialOffset: () =>
      Math.max(rows.length * ESTIMATED_MESSAGE_HEIGHT + gapCount * VIRTUAL_LIST_GAP - initialHeight, 0),
    rangeExtractor: (range) => {
      const indexes = defaultRangeExtractor(range);
      const stickyIndex = getChatStickyRowIndex(rows, range.startIndex);
      if (stickyIndex !== null && !indexes.includes(stickyIndex)) indexes.unshift(stickyIndex);
      return indexes;
    },
  });

  useLayoutEffect(() => {
    if (state.isAtBottom || !virtualizer.isScrolling) return;
    // During scrolling the virtualizer waits for ResizeObserver. Measure newly mounted
    // history before paint so its scroll correction and row positions appear together.
    const sizes = [];
    for (const item of virtualItems) {
      if (virtualizer.itemSizeCache.has(item.key)) continue;
      const element = virtualizer.elementsCache.get(item.key);
      if (element) {
        const size = virtualizer.options.measureElement(element, undefined, virtualizer);
        if (size !== item.size) sizes.push({ index: item.index, size });
      }
    }
    // Read all sizes before writing scroll offsets. Correct rows nearest the reader first
    // so a shorter earlier row cannot move a later one across the anchor mid-batch.
    for (const { index, size } of sizes.reverse()) virtualizer.resizeItem(index, size);
  }, [state, virtualItems, virtualizer]);

  useEffect(() => {
    const view = scrollRef.current?.ownerDocument.defaultView;
    if (!view) return;
    // The browser animates Home. Row corrections written during that animation are applied again
    // once it stops at the top, leaving the reader below the first rows. Jump to the start instead.
    // The element last pressed in the conversation; the browser scrolls around it while focus stays on the page.
    let pressed: HTMLElement | null = null;
    const trackPointer = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      pressed = target && scrollRef.current?.contains(target) ? target : null;
    };
    const trackFocus = (event: FocusEvent) => {
      if (!scrollRef.current?.contains(event.target as Node | null)) pressed = null;
    };
    const scrollToStart = (event: KeyboardEvent) => {
      const element = scrollRef.current;
      if (!element) return;
      const { key, defaultPrevented, altKey, ctrlKey, metaKey, shiftKey } = event;
      const target = event.target as HTMLElement | null;
      const home = { key, defaultPrevented, altKey, ctrlKey, metaKey, shiftKey, target };
      if (!shouldJumpToStart(home, element, pressed)) return;
      event.preventDefault();
      stopScroll();
      virtualizer.scrollToOffset(0);
    };
    // Listen after React so a focused control inside a row can handle Home first.
    view.addEventListener("pointerdown", trackPointer, true);
    view.addEventListener("focusin", trackFocus, true);
    view.addEventListener("keydown", scrollToStart);
    return () => {
      view.removeEventListener("pointerdown", trackPointer, true);
      view.removeEventListener("focusin", trackFocus, true);
      view.removeEventListener("keydown", scrollToStart);
    };
  }, [scrollRef, stopScroll, virtualizer]);

  useTailReady({ onReady, scrollRef });
  const visibleRows = props.onVisibleMessageIdsChange
    ? JSON.stringify(virtualItems.map((item) => rows[item.index].key))
    : "[]";
  const list = useChatMessageVisibility(scrollRef, visibleRows, props.onVisibleMessageIdsChange);

  const range = virtualizer.range;
  const viewingTail =
    isAtBottom || (props.outlineHost && range?.endIndex === rows.length - 1 && virtualizer.isAtEnd(2));
  const currentRow = viewingTail ? rows.length - 1 : (range?.startIndex ?? 0);

  return (
    <Box px="xs" ref={list}>
      {props.outlineHost && (
        <ChatOutline
          host={props.outlineHost}
          rows={rows}
          active={getChatStickyRowIndex(rows, currentRow)}
          onJump={(index) => {
            stopScroll();
            virtualizer.scrollToIndex(index, { align: "start" });
          }}
        />
      )}
      <ChatToolExpansionContext value={toolExpansion}>
        <Box position="relative" width="100%" style={{ height: totalSize }}>
          {virtualItems.map((virtualItem) => {
            const row = rows[virtualItem.index];
            let height: number | undefined;
            if (row.type === "user") {
              const end =
                (measurements[row.endIndex]?.end ?? totalSize) -
                (hasChatRowGap(rows, row.endIndex) ? VIRTUAL_LIST_GAP : 0);
              height = Math.max(virtualItem.size, end - virtualItem.start);
            }
            return (
              <ChatMessageRowLayout
                key={virtualItem.key}
                rowType={row.type}
                occurrences={row.messageIds.length}
                rowId={row.key}
                continues={isChatMessageContinuation(row)}
                partRange={row.type === "response" ? row.partRange : undefined}
                message={row.message}
                index={virtualItem.index}
                start={virtualItem.start}
                height={height}
                hasGap={hasChatRowGap(rows, virtualItem.index)}
                measureElement={virtualizer.measureElement}
                expanded={row.type === "user" && expandedStickyMessageKeys.has(row.key)}
                animatedKeys={animatedKeys.has(row.key) ? animatedKeys : undefined}
                toolActivity={activity?.rowKey === row.key ? activity : undefined}
                onToggleStickyMessage={onToggleStickyMessage}
                streaming={row.type === "response" && row.streaming}
                hideQuestionForms={row.type === "response" && (!row.isActiveTurn || hideActiveQuestionForms)}
                showAssistantActions={row.type === "response" && row.showAssistantActions}
                onForkMessage={onForkMessage}
                forkDisabledReason={forkDisabledReason}
              />
            );
          })}
        </Box>
      </ChatToolExpansionContext>
    </Box>
  );
};
