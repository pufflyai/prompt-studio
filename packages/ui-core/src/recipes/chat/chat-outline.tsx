/** @jsxImportSource @emotion/react */
import { useVirtualizer } from "@tanstack/react-virtual";
import { createListboxController, Listbox, ListboxItem } from "@ui-sdk/react/listbox";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

export interface ChatOutlineEntry {
  id: string | number;
  label: string;
  reply?: string;
}

export interface ChatOutlineProps {
  entries: readonly ChatOutlineEntry[];
  active?: ChatOutlineEntry["id"];
  onJump: (entry: ChatOutlineEntry) => void;
}

export const ChatOutline = ({ entries, active, onJump }: ChatOutlineProps) => {
  const [controller] = useState(createListboxController<ChatOutlineEntry>);
  const [keyboardPreview, setKeyboardPreview] = useState<ChatOutlineEntry["id"]>();
  const [hoverPreview, setHoverPreview] = useState<ChatOutlineEntry["id"]>();
  const scroller = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const pitch = height ? Math.max(4, Math.min(16, Math.floor(height / Math.max(1, entries.length)))) : 16;
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const measure = () => setHeight(node.clientHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, []);
  const items = useMemo(() => entries.map((entry) => ({ value: entry, label: entry.label })), [entries]);
  const activeIndex = entries.findIndex(({ id }) => id === active);
  const list = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scroller.current,
    getItemKey: (index) => entries[index].id,
    estimateSize: () => pitch,
    overscan: 3,
  });
  useLayoutEffect(() => {
    if (pitch) list.measure();
  }, [list, pitch]);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (node && node !== node.ownerDocument.activeElement && activeIndex >= 0) {
      list.scrollToIndex(activeIndex, { align: "auto" });
    }
  }, [activeIndex, list]);

  return (
    <Listbox<ChatOutlineEntry>
      ref={scroller}
      controller={controller}
      aria-label="Conversation outline"
      items={items}
      itemToValue={({ id }) => `${typeof id}:${id}`}
      value={entries[activeIndex] ?? null}
      activation="manual"
      virtualFocus
      keepInView={false}
      onHighlight={(entry, { index, event }) => {
        if (entry) list.scrollToIndex(index, { align: "auto" });
        if (event?.type === "keydown") setKeyboardPreview(entry?.id);
      }}
      onFocus={(event) => {
        if (event.currentTarget.matches(":focus-visible")) setKeyboardPreview(controller.getHighlighted()?.id);
      }}
      onBlur={() => setKeyboardPreview(undefined)}
      onPointerMove={() => setKeyboardPreview(undefined)}
      onKeyDown={(event) => {
        if (event.key === "Escape") setKeyboardPreview(undefined);
        if (event.key !== "Enter" && event.key !== " ") return;
        const entry = controller.getHighlighted();
        if (entry && entry.id === active) onJump(entry);
      }}
      onValueChange={(entry) => {
        if (entry) onJump(entry);
      }}
      css={{
        display: "block",
        blockSize: "100%",
        inlineSize: "100%",
        boxSizing: "border-box",
        padding: 0,
        border: 0,
        background: "transparent",
        overflowY: "auto",
        scrollbarWidth: "none",
        pointerEvents: "none",
      }}
    >
      <div
        role="presentation"
        style={{
          blockSize: list.getTotalSize(),
          marginBlockStart: Math.max(0, (height - list.getTotalSize()) / 2),
          position: "relative",
        }}
      >
        {list.getVirtualItems().map((row) => {
          const entry = entries[row.index];
          return (
            <Tooltip
              key={row.key}
              type="description"
              delay={0}
              open={entry.id === (keyboardPreview ?? hoverPreview)}
              onOpenChange={(open) => {
                setHoverPreview((current) => {
                  if (open) return entry.id;
                  return current === entry.id ? undefined : current;
                });
              }}
            >
              <TooltipTrigger
                aria-label={entry.label}
                render={
                  <ListboxItem
                    value={entry}
                    label={entry.label}
                    index={row.index}
                    aria-current={entry.id === active ? "location" : undefined}
                    onClick={() => {
                      if (entry.id === active) onJump(entry);
                    }}
                    style={{ blockSize: row.size, insetBlockStart: row.start }}
                    css={{
                      position: "absolute",
                      insetInline: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "start",
                      minBlockSize: 0,
                      padding: "0 var(--pstdio-space-xs)",
                      border: 0,
                      cursor: "pointer",
                      pointerEvents: "auto",
                      background: "transparent",
                      "&:is(:hover, [data-highlighted], [aria-selected=true])": { background: "transparent" },
                      "&::after": {
                        content: '""',
                        inlineSize: "var(--pstdio-space-md)",
                        blockSize: "var(--pstdio-indicator-size)",
                        background: "var(--ui-muted-foreground)",
                        transition:
                          "inline-size var(--pstdio-motion-panel-open) var(--pstdio-motion-enter), background-color var(--pstdio-motion-panel-open) var(--pstdio-motion-enter)",
                        "@media (prefers-reduced-motion: reduce)": { transition: "none" },
                      },
                      "&[aria-current]::after": { background: "var(--ui-foreground)" },
                      "&:hover::after, [data-slot=listbox]:focus-visible &[data-highlighted]::after": {
                        inlineSize: "var(--pstdio-space-inset)",
                        background: "var(--ui-foreground)",
                      },
                    }}
                  />
                }
              />
              <TooltipContent
                side="right"
                css={{ maxInlineSize: "20rem", display: "grid", gap: "var(--pstdio-space-2xs)" }}
              >
                <span
                  css={{ display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflow: "hidden" }}
                >
                  {entry.label}
                </span>
                {entry.reply && (
                  <span
                    css={{
                      display: "-webkit-box",
                      WebkitBoxOrient: "vertical",
                      WebkitLineClamp: 3,
                      overflow: "hidden",
                    }}
                  >
                    {entry.reply}
                  </span>
                )}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </Listbox>
  );
};
