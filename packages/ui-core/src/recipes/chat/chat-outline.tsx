/** @jsxImportSource @emotion/react */
import { useVirtualizer } from "@tanstack/react-virtual";
import { createListboxController, Listbox, ListboxItem } from "@ui-sdk/react/listbox";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { IconButtonTooltip } from "../../components/icon-button";

export interface ChatOutlineEntry {
  id: string | number;
  label: string;
}

export interface ChatOutlineProps {
  entries: readonly ChatOutlineEntry[];
  active?: ChatOutlineEntry["id"];
  onJump: (entry: ChatOutlineEntry) => void;
}

export const ChatOutline = ({ entries, active, onJump }: ChatOutlineProps) => {
  const [controller] = useState(createListboxController<ChatOutlineEntry>);
  const scroller = useRef<HTMLDivElement>(null);
  const items = useMemo(() => entries.map((entry) => ({ value: entry, label: entry.label })), [entries]);
  const activeIndex = entries.findIndex(({ id }) => id === active);
  const list = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scroller.current,
    getItemKey: (index) => entries[index].id,
    estimateSize: () => 20,
    overscan: 3,
  });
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
      onHighlight={(entry, { index }) => {
        if (entry) list.scrollToIndex(index, { align: "auto" });
      }}
      onKeyDown={(event) => {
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
        inlineSize: "calc(var(--pstdio-control-height-compact) + var(--pstdio-space-xs))",
        boxSizing: "border-box",
        padding: 0,
        border: 0,
        background: "transparent",
        overflowY: "auto",
        scrollbarWidth: "none",
      }}
    >
      <div role="presentation" style={{ blockSize: list.getTotalSize(), position: "relative" }}>
        {list.getVirtualItems().map((row) => {
          const entry = entries[row.index];
          return (
            <IconButtonTooltip key={row.key} label={entry.label}>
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
                  justifyContent: "end",
                  minBlockSize: 0,
                  padding: "0 var(--pstdio-space-xs)",
                  border: 0,
                  background: "transparent",
                  "&::after": {
                    content: '""',
                    inlineSize: "var(--pstdio-space-md)",
                    blockSize: "var(--pstdio-border-width)",
                    background: "var(--ui-muted-foreground)",
                    borderRadius: "var(--ui-radius)",
                  },
                  "&:is(:hover, [data-highlighted], [aria-current])::after": {
                    inlineSize: "var(--pstdio-space-xl)",
                    background: "var(--ui-foreground)",
                  },
                  "&[aria-current]::after": { blockSize: "var(--pstdio-indicator-size)" },
                }}
              />
            </IconButtonTooltip>
          );
        })}
      </div>
    </Listbox>
  );
};
