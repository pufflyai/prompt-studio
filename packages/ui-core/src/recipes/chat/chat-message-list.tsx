/** @jsxImportSource @emotion/react */

import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { useLayoutEffect, useState } from "react";
import { type ChatMessage, TranscriptItem } from "./chat-transcript";

interface ChatMessageListProps {
  messages: readonly ChatMessage[];
  pending?: boolean;
  label?: string;
  pendingLabel?: string;
}

export function ChatMessageList({
  messages,
  pending = false,
  label = "Conversation messages",
  pendingLabel = "Preparing a response…",
}: ChatMessageListProps) {
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(() => new Set<number>());
  // The transcript is append-only. A pending row becomes the next assistant message at the same index.
  const count = messages.length + Number(pending);
  const list = useVirtualizer<HTMLDivElement, HTMLLIElement>({
    count,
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
    if (pending) list.scrollToEnd();
  }, [pending, list]);

  const last = messages.at(-1);
  const reply = last?.kind === "assistant" ? last.text : "";
  return (
    <ScrollArea css={{ border: 0, borderRadius: 0, minBlockSize: 0 }}>
      <ScrollAreaViewport ref={setViewport} aria-label={label} css={{ blockSize: "100%" }}>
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
                  {message ? (
                    <TranscriptItem
                      message={message}
                      expanded={expanded.has(item.index)}
                      onExpand={(open) =>
                        setExpanded((current) => {
                          const next = new Set(current);
                          if (open) next.add(item.index);
                          else next.delete(item.index);
                          return next;
                        })
                      }
                    />
                  ) : (
                    <span css={{ color: "var(--ui-muted-foreground)" }}>{pendingLabel}</span>
                  )}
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
  );
}
