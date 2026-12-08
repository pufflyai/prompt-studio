/** @jsxImportSource @emotion/react */

import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { type ComponentType, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChatOutline, type ChatOutlineEntry } from "./chat-outline";
import { type ChatMessage, TranscriptItem } from "./chat-transcript";

interface ChatMessageListProps {
  messages: readonly ChatMessage[];
  pending?: boolean;
  label?: string;
  pendingLabel?: string;
  MessageContent?: ComponentType<{ message: ChatMessage }>;
  outline?: boolean | "compact";
  getMessageKey?: (message: ChatMessage, index: number) => string | number;
}

export function ChatMessageList({
  messages,
  pending = false,
  label = "Conversation messages",
  pendingLabel = "Preparing a response…",
  MessageContent,
  outline = true,
  getMessageKey,
}: ChatMessageListProps) {
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(() => new Set<string | number | bigint>());
  const pinned = useRef(true);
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
  // The transcript is append-only. A pending row becomes the next assistant message at the same index.
  const count = messages.length + Number(pending);
  const list = useVirtualizer<HTMLDivElement, HTMLLIElement>({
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
    initialOffset: () => Math.max(0, count * 72 - (viewport?.clientHeight ?? 0)),
    overscan: 4,
    anchorTo: "end",
    followOnAppend: true,
    scrollEndThreshold: 8,
    useFlushSync: false,
    directDomUpdates: true,
  });

  // Opening the conversation and sending a prompt both take the reader to the latest turn.
  // Subsequent replies follow only while the reader is still at the end.
  useLayoutEffect(() => {
    if (viewport) list.scrollToEnd();
  }, [viewport, list]);
  useLayoutEffect(() => {
    if (!pending) return;
    outlineJump.current = null;
    setActiveTurn(undefined);
    list.scrollToEnd();
  }, [pending, list]);

  const last = messages.at(-1);
  const reply = last?.kind === "assistant" ? last.text : "";
  useLayoutEffect(() => {
    if (reply && viewport && pinned.current) list.scrollToEnd();
  }, [reply, list, viewport]);
  return (
    <div css={{ display: "grid", minBlockSize: 0, minInlineSize: 0, containerType: "inline-size" }}>
      <div
        css={{
          display: "grid",
          minBlockSize: 0,
          minInlineSize: 0,
          position: "relative",
          [`@container (min-width: ${outline === "compact" ? "22rem" : "52rem"})`]: {
            "& [data-chat-outline]": { display: "block" },
          },
          "@container (22rem <= width < 52rem)": {
            '&:has([data-chat-outline]) [data-slot="scroll-area-content"]': {
              paddingInlineStart: "calc(var(--pstdio-space-xs) * 8)",
            },
          },
        }}
      >
        <ScrollArea css={{ border: 0, borderRadius: 0, minBlockSize: 0 }}>
          <ScrollAreaViewport
            ref={setViewport}
            aria-label={label}
            css={{ blockSize: "100%" }}
            onScroll={(event) => {
              const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
              pinned.current = scrollHeight - scrollTop - clientHeight <= 8;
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
            <ScrollAreaContent css={{ padding: "var(--pstdio-space-md) 0 0" }}>
              <ol
                aria-label="Messages"
                ref={list.containerRef}
                css={{
                  listStyle: "none",
                  margin: "0 auto",
                  padding: 0,
                  position: "relative",
                  inlineSize: "100%",
                  maxInlineSize: "var(--pstdio-content-width)",
                }}
              >
                {list.getVirtualItems().map((item) => {
                  const message = messages[item.index];
                  return (
                    <li
                      key={item.key}
                      data-index={item.index}
                      aria-setsize={count}
                      aria-posinset={item.index + 1}
                      ref={list.measureElement}
                      css={{
                        position: "absolute",
                        insetInline: 0,
                        insetBlockStart: 0,
                        boxSizing: "border-box",
                        paddingInline: "var(--pstdio-space-md)",
                        paddingBlockEnd: message?.kind === "user" ? "var(--pstdio-space-xl)" : "var(--pstdio-space-md)",
                        minInlineSize: 0,
                        overflowWrap: "anywhere",
                      }}
                    >
                      {message && MessageContent && <MessageContent message={message} />}
                      {message && !MessageContent && (
                        <TranscriptItem
                          message={message}
                          expanded={expanded.has(item.key)}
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
                    </li>
                  );
                })}
              </ol>
            </ScrollAreaContent>
          </ScrollAreaViewport>
          <ScrollAreaScrollbar>
            <ScrollAreaThumb />
          </ScrollAreaScrollbar>
          <span role="status" data-slot="visually-hidden">
            {pending ? pendingLabel : reply}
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
