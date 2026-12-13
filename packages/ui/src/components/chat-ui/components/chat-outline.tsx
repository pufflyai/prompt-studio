import { Box, chakra, IconButton, Stack, Text, useRecipe } from "@chakra-ui/react";
import { ListIcon } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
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
  const styles = useRecipe({ key: "chatOutline" })();
  return enabled ? <Box ref={onAvailable} css={styles} /> : null;
};

interface ChatOutlineProps {
  host: HTMLElement;
  rows: ChatMessageRow[];
  active: number | null;
  onJump: (index: number) => void;
}

// Turns sit 16px apart and close up to 4px as a conversation grows, so the outline fits the panel's height.
const outlineEntryPitch = { max: 16, min: 4 };

const outlineButtonIndex = (target: EventTarget | null) => {
  const button = target instanceof Element ? target.closest<HTMLButtonElement>("[data-outline-entry]") : null;
  if (button) return Number(button.dataset.outlineEntry);
};

export const ChatOutline = ({ host, rows, active, onJump }: ChatOutlineProps) => {
  const entries = getOutlineEntries(rows);
  const hasEntries = entries.length > 0;
  const [selectedEntryId, setSelectedEntryId] = useState<string>();
  const [open, setOpen] = useState(false);
  const [height, setHeight] = useState(0);
  const outlineId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!hasEntries || !viewport.current) return;
    const element = viewport.current;
    const update = () => setHeight(element.clientHeight);
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => observer.disconnect();
  }, [hasEntries]);
  const pitch = Math.max(
    outlineEntryPitch.min,
    Math.min(outlineEntryPitch.max, Math.floor(height / Math.max(1, entries.length))),
  );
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
    if (height > 0 && scroller && activeEntry >= 0 && !scroller.contains(scroller.ownerDocument.activeElement))
      virtualizer.scrollToIndex(activeEntry, { align: "auto" });
  }, [activeEntry, height, virtualizer]);

  if (!hasEntries) return null;
  return createPortal(
    <Box
      data-chat-outline=""
      data-outline-open={open ? "" : undefined}
      style={{ "--chat-outline-height": `${entries.length * outlineEntryPitch.max}px` } as CSSProperties}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse" && !viewport.current?.querySelector(":focus-visible")) setOpen(false);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open || !trigger.current?.offsetWidth) return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        trigger.current.focus({ preventScroll: true });
      }}
    >
      <IconButton
        ref={trigger}
        type="button"
        data-outline-trigger=""
        size="xs"
        variant="outline"
        aria-label="Show conversation outline"
        aria-controls={outlineId}
        aria-expanded={open}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") setOpen(true);
        }}
        onClick={() => setOpen(!open)}
      >
        <ListIcon />
      </IconButton>
      <Box
        as="nav"
        id={outlineId}
        data-outline-rail=""
        aria-label="Conversation outline"
        onKeyDown={moveFocus}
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
                    prompt={entry.prompt}
                    reply={entry.reply}
                    pitch={pitch}
                    active={activeEntry === item.index}
                  />
                </Box>
              );
            })}
          </Box>
        </ScrollArea>
      </Box>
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

const ChatOutlineButton = (props: ChatOutlineButtonProps) => {
  const { index, prompt, reply, pitch, active } = props;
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
        aria-label={prompt}
        aria-current={active ? "location" : undefined}
        style={{ height: pitch }}
      >
        <Box as="span" />
      </chakra.button>
    </Tooltip>
  );
};
