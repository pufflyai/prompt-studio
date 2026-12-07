import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { Tooltip } from "@/components/primitives/tooltip";
import { useVirtualizer } from "@/utils/use-virtualizer";
import type { ChatMessageRow } from "./chat-message-rows";
import { getOutlineEntries } from "./chat-outline-entries";
import "./chat-navigation.css";

export const ChatOutlineHost = ({
  enabled,
  onAvailable,
}: {
  enabled: boolean;
  onAvailable: (host: HTMLDivElement | null) => void;
}) => {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!enabled) return;
    const host = root.current!;
    const update = () => onAvailable(host.clientWidth ? host : null);
    const observer = new ResizeObserver(update);
    observer.observe(host);
    update();
    return () => {
      observer.disconnect();
      onAvailable(null);
    };
  }, [enabled, onAvailable]);
  return enabled ? <div ref={root} className="pstdio-chat-outline-host" /> : null;
};

interface ChatOutlineProps {
  host: HTMLElement;
  rows: ChatMessageRow[];
  active: number | null;
  onJump: (index: number) => void;
}

// Turns sit 16px apart and close up to 4px as a conversation grows, so the outline fits the panel's height.
const outlineEntryPitch = { max: 16, min: 4 };

export const ChatOutline = ({ host, rows, active, onJump }: ChatOutlineProps) => {
  const entries = getOutlineEntries(rows);
  const [selectedEntryId, setSelectedEntryId] = useState<string>();
  const [height, setHeight] = useState(host.clientHeight);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => setHeight(host.clientHeight));
    observer.observe(host);
    setHeight(host.clientHeight);
    return () => observer.disconnect();
  }, [host]);
  const pitch = Math.max(
    outlineEntryPitch.min,
    Math.min(outlineEntryPitch.max, Math.floor(height / Math.max(1, entries.length))),
  );
  const viewport = useRef<HTMLDivElement>(null);
  const { virtualizer, virtualItems, totalSize } = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: entries.length,
    getScrollElement: () => viewport.current,
    getItemKey: (index) => entries[index].id,
    estimateSize: () => pitch,
    overscan: 4,
  });
  useLayoutEffect(() => {
    void pitch;
    virtualizer.measure();
  }, [pitch, virtualizer]);
  const pendingFocus = useRef<number | null>(null);
  const focusEntry = (index: number) => {
    const button = viewport.current?.querySelector<HTMLButtonElement>(`[data-outline-entry="${index}"]`);
    if (!button) return;
    button.focus({ preventScroll: true });
    pendingFocus.current = null;
  };
  useLayoutEffect(() => {
    if (pendingFocus.current !== null) focusEntry(pendingFocus.current);
  });
  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = entries.length - 1;
    else if (event.key === "ArrowUp" || (event.key === "Tab" && event.shiftKey)) next = index - 1;
    else if (event.key === "ArrowDown" || event.key === "Tab") next = index + 1;
    else return;
    if (next < 0 || next >= entries.length) return;
    event.preventDefault();
    pendingFocus.current = next;
    virtualizer.scrollToIndex(next, { align: "auto" });
    focusEntry(next);
  };
  const selectedEntry = selectedEntryId
    ? entries.findIndex((entry) => entry.index === active && entry.id === selectedEntryId)
    : -1;
  const activeEntry = selectedEntry >= 0 ? selectedEntry : entries.findIndex((entry) => entry.index === active);
  useEffect(() => {
    const scroller = viewport.current;
    if (scroller && activeEntry >= 0 && !scroller.contains(scroller.ownerDocument.activeElement))
      virtualizer.scrollToIndex(activeEntry, { align: "auto" });
  }, [activeEntry, virtualizer]);

  return createPortal(
    <nav className="pstdio-chat-outline" aria-label="Conversation outline">
      <ScrollArea
        viewportRef={viewport}
        showVerticalScrollbar={false}
        showHorizontalScrollbar={false}
        style={{ width: "100%", height: "100%", minHeight: 0 }}
      >
        <div
          style={{ position: "relative", ...{ height: totalSize, marginTop: Math.max(0, (height - totalSize) / 2) } }}
        >
          {virtualItems.map((item) => {
            const entry = entries[item.index];
            return (
              <div
                key={item.key}
                data-index={item.index}
                style={{ position: "absolute", width: "100%", ...{ top: item.start } }}
              >
                <Tooltip
                  openDelay={0}
                  closeDelay={0}
                  positioning={{ placement: "right" }}
                  content={
                    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)", maxWidth: "20rem" }}>
                      <p className="pstdio-chat-navigation-preview">{entry.prompt}</p>
                      {entry.reply && (
                        <p className="pstdio-chat-navigation-preview" data-reply>
                          {entry.reply}
                        </p>
                      )}
                    </div>
                  }
                >
                  <button
                    type="button"
                    data-outline-entry={item.index}
                    onKeyDown={(event) => moveFocus(event, item.index)}
                    aria-label={entry.prompt}
                    aria-current={activeEntry === item.index ? "location" : undefined}
                    style={{ height: pitch }}
                    onClick={() => {
                      setSelectedEntryId(entry.id);
                      onJump(entry.index);
                    }}
                  >
                    <span />
                  </button>
                </Tooltip>
              </div>
            );
          })}
        </div>
      </ScrollArea>
    </nav>,
    host,
  );
};
