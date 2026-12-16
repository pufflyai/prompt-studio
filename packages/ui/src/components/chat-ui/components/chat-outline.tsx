import { Box, chakra, Stack, Text } from "@chakra-ui/react";
import { defaultRangeExtractor } from "@tanstack/react-virtual";
import { type CSSProperties, type KeyboardEvent, PureComponent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { Tooltip } from "@/components/primitives/tooltip";
import { outlineEntryPitch } from "@/theme/recipes/chat-outline";
import { useVirtualizer } from "@/utils/use-virtualizer";
import type { ChatMessageRow } from "./chat-message-rows";
import { getOutlineEntries } from "./chat-outline-entries";

export const ChatOutlineHost = ({
  enabled,
  onAvailable,
}: {
  enabled: boolean;
  onAvailable: (host: HTMLDivElement | null) => void;
}) => (enabled ? <Box ref={onAvailable} data-chat-outline-host="" /> : null);

interface ChatOutlineProps {
  host: HTMLElement;
  rows: ChatMessageRow[];
  active: number | null;
  onJump: (index: number) => void;
}

const outlineButtonIndex = (target: EventTarget | null) => {
  const button = target instanceof Element ? target.closest<HTMLButtonElement>("[data-outline-entry]") : null;
  if (button) return Number(button.dataset.outlineEntry);
};

export const ChatOutline = ({ host, rows, active, onJump }: ChatOutlineProps) => {
  const [selectedEntryId, setSelectedEntryId] = useState<string>();
  const [focusedIndex, setFocusedIndex] = useState<number>();
  const entries = getOutlineEntries(rows);
  const hasEntries = entries.length > 0;
  const viewport = useRef<HTMLDivElement>(null);
  const [{ height, compactPitch }, setLayout] = useState({ height: 0, compactPitch: 0 });
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!hasEntries || !element) return;
    const update = () => {
      const height = element.clientHeight;
      const compactPitch = Number(getComputedStyle(host).getPropertyValue("--chat-outline-pitch"));
      setLayout((layout) =>
        layout.height === height && layout.compactPitch === compactPitch ? layout : { height, compactPitch },
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => observer.disconnect();
  }, [host, hasEntries]);
  // The wide rail compresses long histories to fit more turns at a glance.
  const pitch =
    compactPitch ||
    Math.max(outlineEntryPitch.min, Math.min(outlineEntryPitch.max, Math.floor(height / Math.max(1, entries.length))));
  const { virtualizer, virtualItems, totalSize } = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: entries.length,
    getScrollElement: () => viewport.current,
    getItemKey: (index) => entries[index].id,
    estimateSize: () => pitch,
    overscan: 4,
    // Resizing changes both row height and the visible range before scrollToIndex can run.
    // Keep the focused button mounted across that intermediate frame.
    rangeExtractor: (range) => {
      const indexes = defaultRangeExtractor(range);
      if (focusedIndex !== undefined && focusedIndex < range.count && !indexes.includes(focusedIndex)) {
        if (focusedIndex < range.startIndex) indexes.unshift(focusedIndex);
        else indexes.push(focusedIndex);
      }
      return indexes;
    },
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
  const scrollAndFocusEntry = (index: number) => {
    pendingFocus.current = index;
    virtualizer.scrollToIndex(index, { align: "auto" });
    focusEntry(index);
  };
  const moveFocus = (event: KeyboardEvent<HTMLElement>) => {
    const index = outlineButtonIndex(event.target);
    if (index === undefined) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = entries.length - 1;
    else if (event.key === "ArrowUp" || (event.key === "Tab" && event.shiftKey)) next = index - 1;
    else if (event.key === "ArrowDown" || event.key === "Tab") next = index + 1;
    else return;
    if (next < 0 || next >= entries.length) return;
    event.preventDefault();
    scrollAndFocusEntry(next);
  };
  const selectedEntry = selectedEntryId
    ? entries.findIndex((entry) => entry.index === active && entry.id === selectedEntryId)
    : -1;
  const activeEntry = selectedEntry >= 0 ? selectedEntry : entries.findIndex((entry) => entry.index === active);
  const visibleEntry = focusedIndex ?? activeEntry;
  useLayoutEffect(() => {
    void pitch;
    if (height > 0 && visibleEntry >= 0 && visibleEntry < entries.length)
      virtualizer.scrollToIndex(visibleEntry, { align: "auto" });
  }, [visibleEntry, entries.length, height, pitch, virtualizer]);

  if (!hasEntries) return null;
  return createPortal(
    <Box
      as="nav"
      style={{ "--chat-outline-height": `${entries.length * pitch}px` } as CSSProperties}
      data-outline-rail=""
      aria-label="Conversation outline"
      aria-live="off"
      onFocus={(event) => setFocusedIndex(outlineButtonIndex(event.target))}
      onBlur={() => setFocusedIndex(undefined)}
      onKeyDown={moveFocus}
      onPointerOverCapture={(event) => {
        // Keyboard scrolling can move another mark under a stationary mouse. Let only real
        // pointer movement replace the focused turn's preview.
        if (pendingFocus.current !== null || event.currentTarget.querySelector(":focus-visible"))
          event.preventDefault();
      }}
      onClick={(event) => {
        const index = outlineButtonIndex(event.target);
        if (index === undefined) return;
        const entry = entries[index];
        setSelectedEntryId(entry.id);
        onJump(entry.index);
      }}
    >
      <ScrollArea
        viewportRef={viewport}
        w="full"
        h="full"
        minH="0"
        showVerticalScrollbar={compactPitch > 0}
        showHorizontalScrollbar={false}
      >
        <Box position="relative" style={{ height: totalSize, marginTop: Math.max(0, (height - totalSize) / 2) }}>
          {virtualItems.map((item) => {
            const entry = entries[item.index];
            return (
              <ChatOutlineItem
                key={item.key}
                start={item.start}
                index={item.index}
                prompt={entry.prompt}
                reply={entry.reply}
                pitch={pitch}
                active={activeEntry === item.index}
              />
            );
          })}
        </Box>
      </ScrollArea>
    </Box>,
    host,
  );
};

interface ChatOutlineButtonProps {
  index: number;
  prompt: string;
  reply?: string;
  pitch: number;
  active: boolean;
}

// A streaming reply changes its own tooltip while earlier turns stay put.
class ChatOutlineItem extends PureComponent<ChatOutlineButtonProps & { start: number }> {
  render() {
    const { start, ...button } = this.props;
    return (
      <Box data-index={button.index} position="absolute" w="full" style={{ top: start }}>
        <ChatOutlineButton {...button} />
      </Box>
    );
  }
}

const ChatOutlineButton = (props: ChatOutlineButtonProps) => {
  const { index, prompt, reply, pitch, active } = props;
  return (
    <Tooltip
      closeDelay={0}
      positioning={{ placement: "right" }}
      content={
        <Stack gap="2xs" maxW="xs">
          <Text lineClamp={2}>{prompt}</Text>
          {reply && <Text lineClamp={3}>{reply}</Text>}
        </Stack>
      }
    >
      <chakra.button
        type="button"
        data-outline-entry={index}
        aria-label={prompt}
        aria-current={active ? "location" : undefined}
        style={{ height: pitch }}
      >
        <Box as="span" data-outline-mark="" aria-hidden="true" />
      </chakra.button>
    </Tooltip>
  );
};
