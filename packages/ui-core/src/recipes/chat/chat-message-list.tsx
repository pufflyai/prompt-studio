/** @jsxImportSource @emotion/react */

import {
  defaultRangeExtractor,
  measureElement,
  useVirtualizer,
  type VirtualItem,
  type Virtualizer,
} from "@tanstack/react-virtual";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaScrollToEnd,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { ArrowDown } from "lucide-react";
import { type ComponentType, useLayoutEffect, useMemo, useRef, useState } from "react";
import { IconButtonTooltip } from "../../components/icon-button";
import { ChatOutline, type ChatOutlineEntry } from "./chat-outline";
import { type ChatMessage, TranscriptItem } from "./chat-transcript";

interface ChatMessageListProps {
  messages: readonly ChatMessage[];
  pending?: boolean;
  showPendingPlaceholder?: boolean;
  label?: string;
  className?: string;
  pendingLabel?: string;
  MessageContent?: ComponentType<{ message: ChatMessage }>;
  outline?: boolean | "compact";
  onOpenSession?: (id: string) => void;
  getMessageKey?: (message: ChatMessage, index: number) => string | number;
}

const getTurnRows = (messages: readonly ChatMessage[], pending: boolean) => {
  const nextPrompt = new Map<number, number>();
  const promptForRow: number[] = [];
  const responseEnds = new Set<number>();
  let prompt = -1;
  let lastResponse = -1;
  for (const [index, message] of messages.entries()) {
    if (message.kind === "user") {
      if (prompt >= 0) nextPrompt.set(prompt, index);
      if (lastResponse >= 0) responseEnds.add(lastResponse);
      prompt = index;
      lastResponse = -1;
    } else {
      lastResponse = message.kind === "assistant" && message.text.trim() ? index : -1;
    }
    promptForRow.push(prompt);
  }
  if (lastResponse >= 0 && !pending) responseEnds.add(lastResponse);
  promptForRow.push(prompt);
  return { nextPrompt, promptForRow, responseEnds, promptCount: nextPrompt.size + Number(prompt >= 0) };
};

const measureUnseenRows = (list: Virtualizer<HTMLDivElement, HTMLDivElement>, rows: VirtualItem[]) => {
  // Read sizes before shifting scroll offsets, starting corrections nearest the reader.
  const sizes = [];
  for (const item of rows) {
    if (list.itemSizeCache.has(item.key)) continue;
    const element = list.elementsCache.get(item.key);
    if (!element) continue;
    const size = measureElement(element, undefined, list);
    if (size !== item.size) sizes.push({ index: item.index, size });
  }
  for (const { index, size } of sizes.reverse()) list.resizeItem(index, size);
};

const JumpToLatest = () => (
  <IconButtonTooltip label="Scroll to latest message">
    <ScrollAreaScrollToEnd
      data-variant="outline"
      css={{
        position: "absolute",
        zIndex: 2,
        insetInlineStart: "50%",
        insetBlockEnd: "var(--pstdio-space-md)",
        translate: "-50% 0",
        display: "grid",
        placeItems: "center",
        inlineSize: "var(--pstdio-control-height-sm)",
        blockSize: "var(--pstdio-control-height-sm)",
        padding: 0,
        borderRadius: "var(--pstdio-radius-full)",
        border: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
        color: "var(--ui-foreground)",
        background: "var(--ui-background)",
        cursor: "pointer",
        "&:hover": { backgroundColor: "var(--pstdio-surface-hover)" },
        ":not([data-visible])": { visibility: "hidden" },
      }}
    >
      <ArrowDown aria-hidden="true" />
    </ScrollAreaScrollToEnd>
  </IconButtonTooltip>
);

export function ChatMessageList({
  messages,
  pending = false,
  showPendingPlaceholder = pending,
  label = "Conversation messages",
  className,
  pendingLabel = "Preparing a response…",
  MessageContent,
  outline = true,
  onOpenSession,
  getMessageKey,
}: ChatMessageListProps) {
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(() => new Set<string | number | bigint>());
  const pinned = useRef(true);
  const previousScrollTop = useRef(0);
  const outlineJump = useRef<number>(null);
  const [activeTurn, setActiveTurn] = useState<number>();
  const entries = useMemo(() => {
    if (!outline) return [];
    const turns: (ChatOutlineEntry & { id: number })[] = [];
    for (const [index, message] of messages.entries()) {
      if (message.kind === "user") {
        const label = message.text.trim() || message.files?.[0]?.split("/").at(-1) || "Message";
        turns.push({ id: index, label: label.slice(0, 240) });
      } else if (message.kind === "assistant") {
        const turn = turns.at(-1);
        if (turn && !turn.reply) turn.reply = message.text.trim().slice(0, 240);
      }
    }
    return turns;
  }, [messages, outline]);
  const { nextPrompt, promptForRow, responseEnds, promptCount } = useMemo(
    () => getTurnRows(messages, pending),
    [messages, pending],
  );
  const rangeExtractor = useMemo<typeof defaultRangeExtractor>(
    () => (range) => {
      const rows = defaultRangeExtractor(range);
      if (MessageContent) return rows;
      const prompt = promptForRow[range.startIndex];
      return prompt >= 0 && prompt < rows[0] ? [prompt, ...rows] : rows;
    },
    [MessageContent, promptForRow],
  );
  // The transcript is append-only. A pending row becomes the next assistant message at the same index.
  const count = messages.length + Number(showPendingPlaceholder);
  const list = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count,
    getItemKey: (index) => {
      const message = messages[index];
      if (!getMessageKey) return index;
      if (!message) return "pending";
      const key = getMessageKey(message, index);
      return `${typeof key}:${String(key)}`;
    },
    getScrollElement: () => viewport,
    estimateSize: () => 72,
    overscan: 4,
    rangeExtractor,
    anchorTo: "end",
    followOnAppend: true,
    scrollEndThreshold: 8,
    useFlushSync: false,
  });

  // Opening the conversation and sending a prompt both take the reader to the latest turn.
  // Subsequent replies follow only while the reader is still at the end.
  useLayoutEffect(() => {
    if (viewport) list.scrollToEnd();
  }, [viewport, list]);
  const previousPromptCount = useRef(promptCount);
  useLayoutEffect(() => {
    const sentPrompt = promptCount > previousPromptCount.current;
    previousPromptCount.current = promptCount;
    if (!pending && !sentPrompt) return;
    pinned.current = true;
    outlineJump.current = null;
    setActiveTurn(undefined);
    list.scrollToEnd();
  }, [pending, promptCount, list]);

  const last = messages.at(-1);
  const reply = last?.kind === "assistant" ? last.text : "";
  const virtualRows = list.getVirtualItems();
  const totalSize = list.getTotalSize();
  const viewportHeight = list.scrollRect?.height ?? 0;
  useLayoutEffect(() => {
    if (totalSize && viewportHeight && pinned.current) list.scrollToEnd();
  }, [totalSize, viewportHeight, list]);
  useLayoutEffect(() => {
    if (!pinned.current && list.isScrolling) measureUnseenRows(list, virtualRows);
  }, [list, virtualRows]);

  return (
    <div
      className={className}
      css={{ display: "grid", minBlockSize: 0, minInlineSize: 0, containerType: "inline-size" }}
    >
      <div
        css={{
          display: "grid",
          minBlockSize: 0,
          minInlineSize: 0,
          position: "relative",
          [`@container (min-width: ${outline === "compact" ? "22rem" : "52rem"})`]: {
            "& [data-chat-outline]": { display: "block" },
          },
        }}
      >
        <ScrollArea css={{ border: 0, borderRadius: 0, minBlockSize: 0 }}>
          <ScrollAreaViewport
            ref={setViewport}
            aria-label={label}
            css={{ blockSize: "100%", containerType: "size", overflowAnchor: "none" }}
            onScroll={(event) => {
              const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
              const atEnd = scrollHeight - scrollTop - clientHeight <= 8;
              if (atEnd || scrollTop < previousScrollTop.current - 1) pinned.current = atEnd;
              previousScrollTop.current = scrollTop;
              if (!entries.length) return;
              const jump = outlineJump.current;
              if (jump !== null) {
                const offset = list.getOffsetForIndex(jump, "start")?.[0];
                if (offset !== undefined && Math.abs(scrollTop - offset) < 2) return;
                outlineJump.current = null;
              }
              const index = pinned.current ? messages.length - 1 : list.getVirtualItemForOffset(scrollTop + 1)?.index;
              setActiveTurn(entries.findLast(({ id }) => id <= (index ?? 0))?.id ?? entries[0].id);
            }}
          >
            <ScrollAreaContent
              css={{
                padding: "var(--pstdio-space-md) 0 0",
                ...(outline === "compact" &&
                  entries.length > 1 && {
                    "@container (22rem <= width < 52rem)": {
                      paddingInlineStart: "var(--pstdio-space-3xl)",
                    },
                  }),
              }}
            >
              <ol
                aria-label="Messages"
                style={{ blockSize: totalSize }}
                css={{
                  listStyle: "none",
                  margin: "0 auto",
                  padding: 0,
                  position: "relative",
                  inlineSize: "100%",
                  maxInlineSize: "var(--pstdio-content-width)",
                }}
              >
                {virtualRows.map((item) => {
                  const message = messages[item.index];
                  const sticky = !MessageContent && message?.kind === "user";
                  const next = nextPrompt.get(item.index);
                  const turnEnd = next === undefined ? totalSize : (list.measurementsCache[next]?.start ?? totalSize);
                  return (
                    <li
                      key={item.key}
                      aria-setsize={count}
                      aria-posinset={item.index + 1}
                      style={{ insetBlockStart: item.start, blockSize: sticky ? turnEnd - item.start : undefined }}
                      css={{
                        position: "absolute",
                        insetInline: 0,
                        ...(sticky && { zIndex: 1, pointerEvents: "none" }),
                      }}
                    >
                      <div
                        data-index={item.index}
                        ref={list.measureElement}
                        css={{
                          boxSizing: "border-box",
                          paddingInline: "var(--pstdio-space-md)",
                          paddingBlockEnd: "var(--pstdio-space-md)",
                          minInlineSize: 0,
                          overflowWrap: "anywhere",
                          ...(sticky && { position: "sticky", insetBlockStart: 0 }),
                        }}
                      >
                        <div css={sticky ? { pointerEvents: "auto" } : undefined}>
                          {message && MessageContent && <MessageContent message={message} />}
                          {message && !MessageContent && (
                            <TranscriptItem
                              message={message}
                              expanded={expanded.has(item.key)}
                              showActions={sticky || responseEnds.has(item.index)}
                              onOpenSession={onOpenSession}
                              onExpand={(open) =>
                                setExpanded((current) => {
                                  const next = new Set(current);
                                  if (open) next.add(item.key);
                                  else next.delete(item.key);
                                  return next;
                                })
                              }
                            />
                          )}
                          {!message && <span css={{ color: "var(--ui-muted-foreground)" }}>{pendingLabel}</span>}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </ScrollAreaContent>
          </ScrollAreaViewport>
          <ScrollAreaScrollbar>
            <ScrollAreaThumb />
          </ScrollAreaScrollbar>
          <JumpToLatest />
          <span role="status" data-slot="visually-hidden">
            {showPendingPlaceholder ? pendingLabel : !pending && reply}
          </span>
        </ScrollArea>
        {entries.length > 1 && (
          <div
            data-chat-outline=""
            css={{
              display: "none",
              position: "absolute",
              zIndex: 2,
              insetBlock: 0,
              insetInlineStart: "var(--pstdio-space-xs)",
              inlineSize: "calc(var(--pstdio-space-xs) * 9)",
              pointerEvents: "none",
            }}
          >
            <ChatOutline
              entries={entries}
              active={activeTurn ?? entries.at(-1)?.id}
              onJump={({ id }) => {
                if (typeof id !== "number") return;
                pinned.current = false;
                outlineJump.current = id;
                list.scrollToIndex(id, { align: "start" });
                setActiveTurn(id);
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
