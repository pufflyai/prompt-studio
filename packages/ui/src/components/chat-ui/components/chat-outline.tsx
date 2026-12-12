import { Box, chakra, Stack, Text, useRecipe } from "@chakra-ui/react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { Tooltip } from "@/components/primitives/tooltip";
import { useVirtualizer } from "@/utils/use-virtualizer";
import type { ChatMessageRow } from "./chat-message-rows";
import { getOutlineEntries } from "./chat-outline-entries";

export const ChatOutlineHost = ({
  enabled,
  onAvailable,
}: {
  enabled: boolean;
  onAvailable: (host: HTMLDivElement | null) => void;
}) => {
  const root = useRef<HTMLDivElement>(null);
  const styles = useRecipe({ key: "chatOutline" })();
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
  return enabled ? <Box ref={root} css={styles} /> : null;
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
  const selectEntry = (id: string, index: number) => {
    setSelectedEntryId(id);
    onJump(index);
  };
  useEffect(() => {
    const scroller = viewport.current;
    if (scroller && activeEntry >= 0 && !scroller.contains(scroller.ownerDocument.activeElement))
      virtualizer.scrollToIndex(activeEntry, { align: "auto" });
  }, [activeEntry, virtualizer]);

  return createPortal(
    <Box as="nav" aria-label="Conversation outline" w="full" h="full" maxH="full" display="flex">
      <ScrollArea
        viewportRef={viewport}
        w="full"
        h="full"
        minH="0"
        showVerticalScrollbar={false}
        showHorizontalScrollbar={false}
      >
        <Box position="relative" style={{ height: totalSize, marginTop: Math.max(0, (height - totalSize) / 2) }}>
          {virtualItems.map((item) => {
            const entry = entries[item.index];
            return (
              <Box key={item.key} data-index={item.index} position="absolute" w="full" style={{ top: item.start }}>
                <ChatOutlineButton
                  index={item.index}
                  id={entry.id}
                  rowIndex={entry.index}
                  prompt={entry.prompt}
                  reply={entry.reply}
                  pitch={pitch}
                  active={activeEntry === item.index}
                  onMoveFocus={moveFocus}
                  onSelect={selectEntry}
                />
              </Box>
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
  id: string;
  rowIndex: number;
  prompt: string;
  reply?: string;
  pitch: number;
  active: boolean;
  onMoveFocus: (event: KeyboardEvent<HTMLButtonElement>, index: number) => void;
  onSelect: (id: string, index: number) => void;
}

const ChatOutlineButton = (props: ChatOutlineButtonProps) => {
  const { index, id, rowIndex, prompt, reply, pitch, active, onMoveFocus, onSelect } = props;
  return (
    <Tooltip
      openDelay={0}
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
        onKeyDown={(event) => onMoveFocus(event, index)}
        aria-label={prompt}
        aria-current={active ? "location" : undefined}
        style={{ height: pitch }}
        onClick={() => onSelect(id, rowIndex)}
      >
        <Box as="span" />
      </chakra.button>
    </Tooltip>
  );
};
